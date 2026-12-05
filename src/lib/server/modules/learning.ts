import { and, asc, count, desc, eq, gte, isNull, lt, sql, sum } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { flashcards, goals, notes, planItems, reviews, studySessions, subjects, tasks, topics } from "@/db/schema";
import { DEFAULT_PREFS, REWARD_RULES, type UserPrefs } from "@/lib/shared/catalog";
import { fail, startOfLocalDay, startOfLocalWeek } from "../core";
import { rewardGoal, rewardReview } from "../economy";
import { route, uuidSchema } from "../router";
import { preferences } from "@/db/schema";

const id = (v: string) => uuidSchema.parse(v);
const optId = z.string().uuid().nullish();

async function checkOwn(userId: string, kind: "subject" | "topic", v: string | null | undefined) {
  if (!v) return null;
  const t = kind === "subject" ? subjects : topics;
  const [r] = await db.select({ id: t.id }).from(t).where(and(eq(t.id, v), eq(t.userId, userId)));
  if (!r) return fail(400, "موضوع یا مبحث نامعتبر است.");
  return v;
}

/* ───────── goals ───────── */
type Goal = typeof goals.$inferSelect;
async function progressOf(userId: string, g: Goal) {
  if (g.metric === "manual") return g.completedAt ? g.target : 0;
  if (g.metric === "reviews") {
    const [r] = await db.select({ n: count() }).from(reviews).where(and(eq(reviews.userId, userId), gte(reviews.createdAt, g.startsAt), lt(reviews.createdAt, g.endsAt)));
    return Number(r.n);
  }
  const where = and(
    eq(studySessions.userId, userId), eq(studySessions.kind, "focus"),
    gte(studySessions.endedAt, g.startsAt), lt(studySessions.endedAt, g.endsAt),
    g.subjectId ? eq(studySessions.subjectId, g.subjectId) : undefined,
  );
  if (g.metric === "sessions") {
    const [r] = await db.select({ n: count() }).from(studySessions).where(and(where, gte(studySessions.focusSeconds, REWARD_RULES.minRewardSeconds)));
    return Number(r.n);
  }
  const [r] = await db.select({ s: sum(studySessions.focusSeconds) }).from(studySessions).where(where);
  return Math.floor(Number(r?.s ?? 0) / 60);
}

export async function evaluateGoals(userId: string, _tz: number) {
  void _tz;
  const open = await db.select().from(goals).where(and(eq(goals.userId, userId), isNull(goals.completedAt), lt(goals.startsAt, new Date())));
  for (const g of open) {
    if (g.metric === "manual") continue;
    const p = await progressOf(userId, g);
    if (p >= g.target) {
      const upd = await db.update(goals).set({ completedAt: new Date() }).where(and(eq(goals.id, g.id), isNull(goals.completedAt))).returning({ id: goals.id });
      if (upd.length) await rewardGoal(userId, g.id);
    }
  }
}

/* ───────── spaced repetition (SM-2 variant, user-configurable) ───────── */
export function schedule(card: { ease: number; intervalDays: number; reps: number; lapses: number }, rating: number, cfg: UserPrefs["srs"]) {
  let { ease, intervalDays, reps, lapses } = card;
  if (rating === 1) {
    lapses += 1; reps = 0; intervalDays = 0; ease = Math.max(1.3, ease - 0.2);
  } else {
    if (rating === 2) {
      intervalDays = reps === 0 ? cfg.firstIntervals[0] * 0.5 : Math.max(1, intervalDays * cfg.hardFactor);
      ease = Math.max(1.3, ease - 0.15);
    } else if (rating === 3) {
      intervalDays = reps === 0 ? cfg.firstIntervals[0] : reps === 1 ? cfg.firstIntervals[1] : intervalDays * ease;
    } else {
      intervalDays = reps === 0 ? cfg.firstIntervals[1] : Math.max(cfg.firstIntervals[1], intervalDays * ease * cfg.easyBonus);
      ease = ease + 0.15;
    }
    reps += 1;
  }
  intervalDays = Math.min(cfg.maxIntervalDays, intervalDays);
  const dueMs = rating === 1 ? 10 * 60_000 : intervalDays * 86400_000;
  return { ease, intervalDays, reps, lapses, dueAt: new Date(Date.now() + dueMs) };
}

export function register() {
  /* subjects & topics */
  route("GET", "/subjects", async (c) => {
    const subs = await db.select().from(subjects).where(and(eq(subjects.userId, c.user.id), eq(subjects.archived, false))).orderBy(asc(subjects.createdAt));
    const tops = await db.select().from(topics).where(eq(topics.userId, c.user.id)).orderBy(asc(topics.createdAt));
    const mins = await db.select({ subjectId: studySessions.subjectId, s: sum(studySessions.focusSeconds) }).from(studySessions)
      .where(and(eq(studySessions.userId, c.user.id), eq(studySessions.kind, "focus"))).groupBy(studySessions.subjectId);
    const cards = await db.select({ subjectId: flashcards.subjectId, n: count() }).from(flashcards).where(eq(flashcards.userId, c.user.id)).groupBy(flashcards.subjectId);
    return {
      items: subs.map((s) => ({
        ...s,
        topics: tops.filter((t) => t.subjectId === s.id),
        focusMinutes: Math.floor(Number(mins.find((m) => m.subjectId === s.id)?.s ?? 0) / 60),
        cards: Number(cards.find((m) => m.subjectId === s.id)?.n ?? 0),
      })),
    };
  });
  route("POST", "/subjects", async (c) => {
    const b = await c.body(z.object({ name: z.string().trim().min(1).max(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#7CC7EE") }));
    const [n] = await db.select({ n: count() }).from(subjects).where(eq(subjects.userId, c.user.id));
    if (Number(n.n) >= 60) return fail(400, "حداکثر ۶۰ موضوع مجاز است.");
    const [r] = await db.insert(subjects).values({ userId: c.user.id, ...b }).returning();
    return { item: r };
  });
  route("PATCH", "/subjects/:id", async (c) => {
    const b = await c.body(z.object({ name: z.string().trim().min(1).max(60).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }));
    await db.update(subjects).set(b).where(and(eq(subjects.id, id(c.params.id)), eq(subjects.userId, c.user.id)));
    return { ok: true };
  });
  route("DELETE", "/subjects/:id", async (c) => {
    await db.delete(subjects).where(and(eq(subjects.id, id(c.params.id)), eq(subjects.userId, c.user.id)));
    return { ok: true };
  });
  route("POST", "/subjects/:id/topics", async (c) => {
    const b = await c.body(z.object({ name: z.string().trim().min(1).max(80) }));
    const sid = await checkOwn(c.user.id, "subject", id(c.params.id));
    const [r] = await db.insert(topics).values({ userId: c.user.id, subjectId: sid!, name: b.name }).returning();
    return { item: r };
  });
  route("PATCH", "/topics/:id", async (c) => {
    const b = await c.body(z.object({
      name: z.string().trim().min(1).max(80).optional(), difficult: z.boolean().optional(),
      needsReview: z.boolean().optional(), understanding: z.number().int().min(0).max(5).optional(),
    }));
    await db.update(topics).set(b).where(and(eq(topics.id, id(c.params.id)), eq(topics.userId, c.user.id)));
    return { ok: true };
  });
  route("DELETE", "/topics/:id", async (c) => {
    await db.delete(topics).where(and(eq(topics.id, id(c.params.id)), eq(topics.userId, c.user.id)));
    return { ok: true };
  });

  /* tasks */
  route("GET", "/tasks", async (c) => ({
    items: await db.select().from(tasks).where(eq(tasks.userId, c.user.id)).orderBy(asc(tasks.done), desc(tasks.createdAt)).limit(100),
  }));
  route("POST", "/tasks", async (c) => {
    const b = await c.body(z.object({ title: z.string().trim().min(1).max(120), subjectId: optId, topicId: optId }));
    const subjectId = await checkOwn(c.user.id, "subject", b.subjectId);
    const topicId = await checkOwn(c.user.id, "topic", b.topicId);
    const [r] = await db.insert(tasks).values({ userId: c.user.id, title: b.title, subjectId, topicId }).returning();
    return { item: r };
  });
  route("PATCH", "/tasks/:id", async (c) => {
    const b = await c.body(z.object({ done: z.boolean() }));
    await db.update(tasks).set({ done: b.done }).where(and(eq(tasks.id, id(c.params.id)), eq(tasks.userId, c.user.id)));
    return { ok: true };
  });
  route("DELETE", "/tasks/:id", async (c) => {
    await db.delete(tasks).where(and(eq(tasks.id, id(c.params.id)), eq(tasks.userId, c.user.id)));
    return { ok: true };
  });

  /* goals */
  route("GET", "/goals", async (c) => {
    await evaluateGoals(c.user.id, c.tz);
    const rows = await db.select({ g: goals, subject: subjects.name }).from(goals).leftJoin(subjects, eq(subjects.id, goals.subjectId))
      .where(eq(goals.userId, c.user.id)).orderBy(desc(goals.createdAt)).limit(80);
    const now = Date.now();
    const items = [];
    for (const { g, subject } of rows) {
      const progress = await progressOf(c.user.id, g);
      items.push({ ...g, subject, progress, expired: !g.completedAt && g.endsAt.getTime() < now });
    }
    return { items };
  });
  route("POST", "/goals", async (c) => {
    const b = await c.body(z.object({
      title: z.string().trim().min(1).max(100), kind: z.enum(["daily", "weekly", "long_term"]),
      metric: z.enum(["focus_minutes", "sessions", "reviews", "manual"]),
      target: z.number().int().min(1).max(100000), subjectId: optId, days: z.number().int().min(1).max(365).default(30),
    }));
    const subjectId = await checkOwn(c.user.id, "subject", b.subjectId);
    const now = Date.now();
    let start: number, end: number;
    if (b.kind === "daily") { start = startOfLocalDay(now, c.tz); end = start + 86400_000; }
    else if (b.kind === "weekly") { start = startOfLocalWeek(now, c.tz); end = start + 7 * 86400_000; }
    else { start = now; end = now + b.days * 86400_000; }
    const [r] = await db.insert(goals).values({ userId: c.user.id, title: b.title, kind: b.kind, metric: b.metric, target: b.target, subjectId, startsAt: new Date(start), endsAt: new Date(end) }).returning();
    return { item: r };
  });
  route("POST", "/goals/:id/complete", async (c) => {
    const [g] = await db.select().from(goals).where(and(eq(goals.id, id(c.params.id)), eq(goals.userId, c.user.id)));
    if (!g) return fail(404, "هدف پیدا نشد.");
    if (g.metric !== "manual") return fail(400, "پیشرفت این هدف خودکار محاسبه می‌شود.");
    const upd = await db.update(goals).set({ completedAt: new Date() }).where(and(eq(goals.id, g.id), isNull(goals.completedAt))).returning({ id: goals.id });
    if (upd.length) await rewardGoal(c.user.id, g.id);
    return { ok: true };
  });
  route("DELETE", "/goals/:id", async (c) => {
    await db.delete(goals).where(and(eq(goals.id, id(c.params.id)), eq(goals.userId, c.user.id)));
    return { ok: true };
  });

  /* weekly study plan */
  route("GET", "/plan", async (c) => {
    const items = await db.select({ p: planItems, subject: subjects.name, color: subjects.color }).from(planItems)
      .leftJoin(subjects, eq(subjects.id, planItems.subjectId)).where(eq(planItems.userId, c.user.id)).orderBy(asc(planItems.weekday));
    const dayStart = new Date(startOfLocalDay(Date.now(), c.tz));
    const done = await db.select({ subjectId: studySessions.subjectId, s: sum(studySessions.focusSeconds) }).from(studySessions)
      .where(and(eq(studySessions.userId, c.user.id), eq(studySessions.kind, "focus"), gte(studySessions.endedAt, dayStart))).groupBy(studySessions.subjectId);
    const today = (new Date(Date.now() + c.tz * 60_000).getUTCDay() + 1) % 7;
    return {
      today,
      items: items.map(({ p, subject, color }) => ({
        ...p, subject, color,
        doneMinutes: p.weekday === today ? Math.floor(Number(done.find((d) => d.subjectId === p.subjectId)?.s ?? 0) / 60) : null,
      })),
    };
  });
  route("POST", "/plan", async (c) => {
    const b = await c.body(z.object({ weekday: z.number().int().min(0).max(6), subjectId: optId, minutes: z.number().int().min(5).max(720), note: z.string().trim().max(120).default("") }));
    const subjectId = await checkOwn(c.user.id, "subject", b.subjectId);
    const [r] = await db.insert(planItems).values({ userId: c.user.id, weekday: b.weekday, minutes: b.minutes, note: b.note, subjectId }).returning();
    return { item: r };
  });
  route("DELETE", "/plan/:id", async (c) => {
    await db.delete(planItems).where(and(eq(planItems.id, id(c.params.id)), eq(planItems.userId, c.user.id)));
    return { ok: true };
  });

  /* notes */
  route("GET", "/notes", async (c) => ({
    items: await db.select({ n: notes, subject: subjects.name }).from(notes).leftJoin(subjects, eq(subjects.id, notes.subjectId))
      .where(eq(notes.userId, c.user.id)).orderBy(desc(notes.updatedAt)).limit(100)
      .then((r) => r.map((x) => ({ ...x.n, subject: x.subject }))),
  }));
  const noteBody = z.object({
    title: z.string().trim().min(1).max(100), body: z.string().max(20000).default(""),
    kind: z.enum(["note", "explanation"]).default("note"), subjectId: optId, topicId: optId,
  });
  route("POST", "/notes", async (c) => {
    const b = await c.body(noteBody);
    const subjectId = await checkOwn(c.user.id, "subject", b.subjectId);
    const topicId = await checkOwn(c.user.id, "topic", b.topicId);
    const [r] = await db.insert(notes).values({ userId: c.user.id, ...b, subjectId, topicId }).returning();
    return { item: r };
  });
  route("PUT", "/notes/:id", async (c) => {
    const b = await c.body(noteBody);
    const subjectId = await checkOwn(c.user.id, "subject", b.subjectId);
    const topicId = await checkOwn(c.user.id, "topic", b.topicId);
    await db.update(notes).set({ ...b, subjectId, topicId, updatedAt: new Date() }).where(and(eq(notes.id, id(c.params.id)), eq(notes.userId, c.user.id)));
    return { ok: true };
  });
  route("DELETE", "/notes/:id", async (c) => {
    await db.delete(notes).where(and(eq(notes.id, id(c.params.id)), eq(notes.userId, c.user.id)));
    return { ok: true };
  });

  /* flashcards */
  route("GET", "/cards", async (c) => {
    const rows = await db.select({ c: flashcards, subject: subjects.name }).from(flashcards).leftJoin(subjects, eq(subjects.id, flashcards.subjectId))
      .where(eq(flashcards.userId, c.user.id)).orderBy(asc(flashcards.dueAt)).limit(300);
    return { items: rows.map((r) => ({ ...r.c, subject: r.subject })) };
  });
  route("GET", "/cards/due", async (c) => {
    const subjectId = c.query.get("subjectId");
    const where = and(eq(flashcards.userId, c.user.id), sql`${flashcards.dueAt} <= now()`, subjectId ? eq(flashcards.subjectId, id(subjectId)) : undefined);
    const items = await db.select().from(flashcards).where(where).orderBy(desc(flashcards.difficult), asc(flashcards.dueAt)).limit(30);
    const [t] = await db.select({ n: count() }).from(flashcards).where(where);
    return { items, totalDue: Number(t.n) };
  });
  route("POST", "/cards", async (c) => {
    const b = await c.body(z.object({ front: z.string().trim().min(1).max(500), back: z.string().trim().min(1).max(1000), subjectId: optId, topicId: optId, difficult: z.boolean().default(false) }));
    const subjectId = await checkOwn(c.user.id, "subject", b.subjectId);
    const topicId = await checkOwn(c.user.id, "topic", b.topicId);
    const [p] = await db.select().from(preferences).where(eq(preferences.userId, c.user.id));
    const ease = ((p?.data as Partial<UserPrefs> | undefined)?.srs?.startEase) ?? DEFAULT_PREFS.srs.startEase;
    const [r] = await db.insert(flashcards).values({ userId: c.user.id, ...b, subjectId, topicId, ease }).returning();
    return { item: r };
  });
  route("PATCH", "/cards/:id", async (c) => {
    const b = await c.body(z.object({ front: z.string().trim().min(1).max(500).optional(), back: z.string().trim().min(1).max(1000).optional(), difficult: z.boolean().optional() }));
    await db.update(flashcards).set(b).where(and(eq(flashcards.id, id(c.params.id)), eq(flashcards.userId, c.user.id)));
    return { ok: true };
  });
  route("DELETE", "/cards/:id", async (c) => {
    await db.delete(flashcards).where(and(eq(flashcards.id, id(c.params.id)), eq(flashcards.userId, c.user.id)));
    return { ok: true };
  });
  route("POST", "/cards/:id/review", async (c) => {
    const b = await c.body(z.object({ rating: z.number().int().min(1).max(4), selfExplanation: z.string().trim().max(600).optional() }));
    const [card] = await db.select().from(flashcards).where(and(eq(flashcards.id, id(c.params.id)), eq(flashcards.userId, c.user.id)));
    if (!card) return fail(404, "کارت پیدا نشد.");
    if (card.dueAt.getTime() > Date.now()) return fail(409, "موعد مرور این کارت هنوز نرسیده است.");
    const [p] = await db.select().from(preferences).where(eq(preferences.userId, c.user.id));
    const cfg = { ...DEFAULT_PREFS.srs, ...(((p?.data as Partial<UserPrefs> | undefined)?.srs) ?? {}) };
    const next = schedule(card, b.rating, cfg);
    // optimistic guard: only the first review of this due-instance succeeds
    const upd = await db.update(flashcards).set(next).where(and(eq(flashcards.id, card.id), sql`${flashcards.dueAt} <= now()`)).returning({ id: flashcards.id });
    if (!upd.length) return fail(409, "این کارت هم‌اکنون مرور شده است.");
    const [rv] = await db.insert(reviews).values({ userId: c.user.id, cardId: card.id, rating: b.rating, selfExplanation: b.selfExplanation || null, intervalAfterDays: next.intervalDays }).returning({ id: reviews.id });
    const xp = await rewardReview(c.user.id, rv.id, c.tz);
    await evaluateGoals(c.user.id, c.tz);
    const { checkAchievements } = await import("../economy");
    await checkAchievements(c.user.id);
    return { next: { dueAt: next.dueAt, intervalDays: next.intervalDays }, xp };
  }, { limit: [120, 60_000] });
}
