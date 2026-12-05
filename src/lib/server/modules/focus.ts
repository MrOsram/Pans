import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { studySessions, subjects, tasks, timerPresets, topics, roomMembers } from "@/db/schema";
import { audit, fail } from "../core";
import { rewardFocusSession } from "../economy";
import { evaluateGoals } from "./learning";
import { route, uuidSchema } from "../router";

type Session = typeof studySessions.$inferSelect;

/** Measured focus milliseconds from server clocks only. */
export function measuredMs(s: Pick<Session, "status" | "accumulatedMs" | "lastResumedAt">, now = Date.now()) {
  const live = s.status === "running" && s.lastResumedAt ? now - s.lastResumedAt.getTime() : 0;
  return s.accumulatedMs + Math.max(0, live);
}
const view = (s: Session) => ({
  id: s.id, kind: s.kind, mode: s.mode, status: s.status, plannedSeconds: s.plannedSeconds, intention: s.intention,
  subjectId: s.subjectId, topicId: s.topicId, taskId: s.taskId, roomId: s.roomId, startedAt: s.startedAt,
  elapsedMs: measuredMs(s), serverNow: Date.now(), focusSeconds: s.focusSeconds, xpAwarded: s.xpAwarded, coinsAwarded: s.coinsAwarded, endedAt: s.endedAt,
});

async function active(userId: string) {
  const [s] = await db.select().from(studySessions).where(and(eq(studySessions.userId, userId), sql`${studySessions.status} in ('running','paused')`));
  return s ?? null;
}

async function ownedRef(userId: string, table: typeof subjects | typeof topics | typeof tasks, id: string | null | undefined) {
  if (!id) return null;
  const [r] = await db.select({ id: table.id }).from(table).where(and(eq(table.id, id), eq(table.userId, userId)));
  if (!r) return fail(400, "مورد انتخاب‌شده معتبر نیست.");
  return id;
}

export function register() {
  route("GET", "/focus/active", async (c) => {
    const s = await active(c.user.id);
    return { session: s ? view(s) : null, serverNow: Date.now() };
  });

  route("POST", "/focus/start", async (c) => {
    const b = await c.body(z.object({
      kind: z.enum(["focus", "break"]).default("focus"),
      mode: z.enum(["pomodoro", "stopwatch", "countdown", "custom"]),
      plannedSeconds: z.number().int().min(60).max(12 * 3600).nullable(),
      intention: z.string().trim().max(160).default(""),
      subjectId: z.string().uuid().nullish(),
      topicId: z.string().uuid().nullish(),
      taskId: z.string().uuid().nullish(),
      roomId: z.string().uuid().nullish(),
    }));
    if (b.mode !== "stopwatch" && !b.plannedSeconds) return fail(400, "مدت جلسه را مشخص کنید.");
    if (await active(c.user.id)) return fail(409, "یک جلسه فعال دارید؛ ابتدا آن را پایان دهید.");
    const subjectId = await ownedRef(c.user.id, subjects, b.subjectId);
    const topicId = await ownedRef(c.user.id, topics, b.topicId);
    const taskId = await ownedRef(c.user.id, tasks, b.taskId);
    let roomId: string | null = null;
    if (b.roomId) {
      const [m] = await db.select().from(roomMembers).where(and(eq(roomMembers.roomId, b.roomId), eq(roomMembers.userId, c.user.id), eq(roomMembers.status, "active")));
      if (!m) return fail(403, "عضو این اتاق نیستید.");
      roomId = b.roomId;
    }
    const now = new Date();
    const [s] = await db.insert(studySessions).values({
      userId: c.user.id, kind: b.kind, mode: b.mode, status: "running",
      plannedSeconds: b.mode === "stopwatch" ? null : b.plannedSeconds, intention: b.intention,
      subjectId, topicId, taskId, roomId, startedAt: now, lastResumedAt: now,
    }).returning();
    return { session: view(s) };
  }, { limit: [30, 60_000] });

  const transition = (path: string, from: string, apply: (s: Session, now: Date) => Partial<Session>) =>
    route("POST", `/focus/${path}`, async (c) => {
      const s = await active(c.user.id);
      if (!s) return fail(404, "جلسه فعالی وجود ندارد.");
      if (s.status !== from) return fail(409, "وضعیت جلسه این عملیات را اجازه نمی‌دهد.");
      const now = new Date();
      const [u] = await db.update(studySessions).set(apply(s, now)).where(and(eq(studySessions.id, s.id), eq(studySessions.status, from))).returning();
      if (!u) return fail(409, "وضعیت جلسه تغییر کرده است.");
      return { session: view(u) };
    });
  transition("pause", "running", (s, now) => ({ status: "paused", accumulatedMs: measuredMs(s, now.getTime()), lastResumedAt: null }));
  transition("resume", "paused", (_s, now) => ({ status: "running", lastResumedAt: now }));

  /** Finish: complete (natural end) or stop (user ended early). Idempotent & race-safe. */
  route("POST", "/focus/finish", async (c) => {
    const b = await c.body(z.object({ reason: z.enum(["complete", "stop"]) }));
    const s = await active(c.user.id);
    if (!s) return fail(404, "جلسه فعالی وجود ندارد (ممکن است قبلاً پایان یافته باشد).");
    const now = new Date();
    let ms = measuredMs(s, now.getTime());
    if (s.plannedSeconds) ms = Math.min(ms, s.plannedSeconds * 1000); // never credit beyond plan
    if (b.reason === "complete" && s.plannedSeconds && ms < s.plannedSeconds * 1000 - 2500) return fail(400, "زمان برنامه‌ریزی‌شده هنوز تمام نشده است.");
    const seconds = Math.floor(ms / 1000);
    const status = b.reason === "complete" ? "completed" : "stopped";
    const [done] = await db.update(studySessions)
      .set({ status, accumulatedMs: ms, lastResumedAt: null, endedAt: now, focusSeconds: seconds })
      .where(and(eq(studySessions.id, s.id), sql`${studySessions.status} in ('running','paused')`))
      .returning();
    if (!done) return fail(409, "این جلسه قبلاً پایان یافته است.");
    let reward = { xp: 0, coins: 0, reason: null as string | null };
    if (done.kind === "focus") {
      reward = await rewardFocusSession(c.user.id, done.id, seconds, c.tz);
      await db.update(studySessions).set({ xpAwarded: reward.xp, coinsAwarded: reward.coins }).where(eq(studySessions.id, done.id));
      await evaluateGoals(c.user.id, c.tz);
    }
    await audit(c.user.id, "focus.finish", { id: done.id, seconds, reason: b.reason }, c.req);
    return { session: view({ ...done, xpAwarded: reward.xp, coinsAwarded: reward.coins }), reward };
  }, { limit: [30, 60_000] });

  route("POST", "/focus/reset", async (c) => {
    const s = await active(c.user.id);
    if (!s) return fail(404, "جلسه فعالی وجود ندارد.");
    await db.delete(studySessions).where(and(eq(studySessions.id, s.id), sql`${studySessions.status} in ('running','paused')`));
    return { ok: true };
  });

  route("GET", "/focus/history", async (c) => {
    const limit = Math.min(100, Math.max(1, Number(c.query.get("limit") ?? 30)));
    const rows = await db.select({
      id: studySessions.id, kind: studySessions.kind, mode: studySessions.mode, status: studySessions.status,
      plannedSeconds: studySessions.plannedSeconds, focusSeconds: studySessions.focusSeconds, intention: studySessions.intention,
      startedAt: studySessions.startedAt, endedAt: studySessions.endedAt, xp: studySessions.xpAwarded, coins: studySessions.coinsAwarded,
      subject: subjects.name, topic: topics.name,
    }).from(studySessions)
      .leftJoin(subjects, eq(subjects.id, studySessions.subjectId))
      .leftJoin(topics, eq(topics.id, studySessions.topicId))
      .where(and(eq(studySessions.userId, c.user.id), sql`${studySessions.status} in ('completed','stopped')`))
      .orderBy(desc(studySessions.startedAt)).limit(limit);
    return { items: rows };
  });

  /* presets */
  route("GET", "/focus/presets", async (c) => ({ items: await db.select().from(timerPresets).where(eq(timerPresets.userId, c.user.id)) }));
  route("POST", "/focus/presets", async (c) => {
    const b = await c.body(z.object({
      name: z.string().trim().min(1).max(40), mode: z.enum(["pomodoro", "countdown", "custom"]),
      focusMinutes: z.number().int().min(1).max(240), breakMinutes: z.number().int().min(1).max(60), longBreakMinutes: z.number().int().min(1).max(90),
    }));
    const [r] = await db.insert(timerPresets).values({ userId: c.user.id, ...b }).returning();
    return { item: r };
  });
  route("DELETE", "/focus/presets/:id", async (c) => {
    await db.delete(timerPresets).where(and(eq(timerPresets.id, uuidSchema.parse(c.params.id)), eq(timerPresets.userId, c.user.id)));
    return { ok: true };
  });
}
