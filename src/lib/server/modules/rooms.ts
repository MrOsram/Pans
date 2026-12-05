import { randomInt } from "node:crypto";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { avatars, blocks, invitations, messages, partyMembers, parties, roomMembers, rooms, users } from "@/db/schema";
import { DEFAULT_AVATAR, levelFromXp, type AvatarConfig } from "@/lib/shared/catalog";
import { ENV_META, isEnvId, type EnvId } from "@/lib/shared/world";
import { audit, fail, notify, rateLimit } from "../core";
import * as hub from "../hub";
import { route, uuidSchema, type Ctx } from "../router";

type Room = typeof rooms.$inferSelect;
type Actor = { id: string; xp: number };
const rid = (v: string) => uuidSchema.parse(v);
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const makeCode = () => Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join("");

export interface TimerState { status: "idle" | "running" | "paused"; durationSec: number; startedAtMs: number; elapsedBeforeMs: number }

export async function createRoomRow(
  user: Actor,
  o: { name: string; environment: string; visibility: "public" | "private"; maxMembers: number; personal?: boolean },
) {
  if (!isEnvId(o.environment)) return fail(400, "محیط نامعتبر است.");
  const meta = ENV_META[o.environment];
  if (levelFromXp(user.xp) < meta.unlockLevel) return fail(403, `این محیط از سطح ${meta.unlockLevel} باز می‌شود.`);
  const open = await db.select({ n: sql<number>`count(*)` }).from(rooms).where(and(eq(rooms.ownerId, user.id), sql`${rooms.closedAt} is null`, eq(rooms.isPersonal, false)));
  if (!o.personal && Number(open[0].n) >= 8) return fail(400, "حداکثر ۸ اتاق باز می‌توانید داشته باشید.");
  for (let i = 0; i < 5; i++) {
    try {
      const [r] = await db.insert(rooms).values({
        name: o.name, ownerId: user.id, environment: o.environment, visibility: o.visibility,
        maxMembers: Math.min(o.maxMembers, meta.capacity), code: makeCode(), isPersonal: !!o.personal,
      }).returning();
      await db.insert(roomMembers).values({ roomId: r.id, userId: user.id, role: "owner" });
      return r;
    } catch (e) {
      if ((e as { code?: string }).code !== "23505") throw e;
    }
  }
  return fail(500, "ساخت اتاق ناموفق بود.");
}

export async function acceptRoomInvite(roomId: string, userId: string) {
  const [m] = await db.select().from(roomMembers).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
  if (m?.status === "banned") return;
  await db.insert(roomMembers).values({ roomId, userId }).onConflictDoNothing();
}

async function loadRoom(roomId: string) {
  const [r] = await db.select().from(rooms).where(eq(rooms.id, roomId));
  if (!r || r.closedAt) return fail(404, "اتاق پیدا نشد یا بسته شده است.");
  return r;
}

async function memberOf(roomId: string, userId: string) {
  const [m] = await db.select().from(roomMembers).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
  return m ?? null;
}

/** Authorisation for entering a room; creates membership when allowed. */
export async function enterRoom(room: Room, user: Actor) {
  const m = await memberOf(room.id, user.id);
  if (m?.status === "banned") return fail(403, "شما از این اتاق مسدود شده‌اید.");
  const [bl] = await db.select().from(blocks).where(and(eq(blocks.blockerId, room.ownerId), eq(blocks.blockedId, user.id)));
  if (bl) return fail(403, "ورود به این اتاق برای شما ممکن نیست.");
  if (!m) {
    let allowed = room.visibility === "public";
    if (!allowed) {
      const [inv] = await db.select().from(invitations).where(and(eq(invitations.kind, "room"), eq(invitations.targetId, room.id), eq(invitations.toUserId, user.id), eq(invitations.status, "accepted")));
      allowed = !!inv;
    }
    if (!allowed) {
      const pm = await db.select({ x: partyMembers.userId }).from(partyMembers).innerJoin(parties, eq(parties.id, partyMembers.partyId)).where(and(eq(parties.roomId, room.id), eq(partyMembers.userId, user.id)));
      allowed = pm.length > 0;
    }
    if (!allowed) return fail(403, "این اتاق خصوصی است؛ با کد دعوت وارد شوید.");
    await db.insert(roomMembers).values({ roomId: room.id, userId: user.id }).onConflictDoNothing();
  }
  const online = hub.onlineCounts().get(room.id) ?? 0;
  const already = hub.currentRoomOf(user.id) === room.id;
  if (!already && online >= room.maxMembers) return fail(409, "ظرفیت اتاق تکمیل است.");
}

async function requireManager(roomId: string, userId: string, ownerOnly = false) {
  const m = await memberOf(roomId, userId);
  if (!m || m.status !== "active" || (ownerOnly ? m.role !== "owner" : m.role === "member")) return fail(403, "برای این کار دسترسی ندارید.");
  return m;
}

export async function streamContext(roomId: string, userId: string) {
  const [room] = await db.select().from(rooms).where(eq(rooms.id, roomId));
  if (!room || room.closedAt) return null;
  const m = await memberOf(roomId, userId);
  if (!m || m.status !== "active") return null;
  const [u] = await db.select({ displayName: users.displayName }).from(users).where(eq(users.id, userId));
  const [av] = await db.select().from(avatars).where(eq(avatars.userId, userId));
  const bl = await db.select({ b: blocks.blockedId }).from(blocks).where(eq(blocks.blockerId, userId));
  const msgs = await db.select({ id: messages.id, userId: messages.userId, name: users.displayName, body: messages.body, at: messages.createdAt })
    .from(messages).innerJoin(users, eq(users.id, messages.userId)).where(eq(messages.roomId, roomId)).orderBy(desc(messages.createdAt)).limit(40);
  const members = await db.select({ userId: users.id, name: users.displayName, role: roomMembers.role, status: roomMembers.status })
    .from(roomMembers).innerJoin(users, eq(users.id, roomMembers.userId)).where(eq(roomMembers.roomId, roomId));
  return {
    room, member: m, name: u?.displayName ?? "کاربر",
    avatar: (av?.config ?? DEFAULT_AVATAR) as AvatarConfig,
    blocked: new Set(bl.map((x) => x.b)),
    messages: msgs.reverse().map((x) => ({ ...x, at: x.at.getTime() })).filter((x) => !bl.some((b) => b.b === x.userId)),
    members,
  };
}

const publicView = (r: Room, online: number, owner?: string) => ({
  id: r.id, name: r.name, environment: r.environment, visibility: r.visibility, maxMembers: r.maxMembers,
  online, ownerId: r.ownerId, owner, code: r.code, isPersonal: r.isPersonal, createdAt: r.createdAt,
});

export function register() {
  route("GET", "/rooms", async (c) => {
    const counts = hub.onlineCounts();
    const scope = c.query.get("scope") === "mine" ? "mine" : "public";
    if (scope === "public") {
      const rows = await db.select({ r: rooms, owner: users.displayName }).from(rooms).innerJoin(users, eq(users.id, rooms.ownerId))
        .where(and(eq(rooms.visibility, "public"), sql`${rooms.closedAt} is null`, eq(rooms.isPersonal, false))).orderBy(desc(rooms.createdAt)).limit(60);
      const items = rows.map((x) => ({ ...publicView(x.r, counts.get(x.r.id) ?? 0, x.owner), code: undefined }));
      items.sort((a, b) => b.online - a.online);
      return { items };
    }
    const rows = await db.select({ r: rooms, owner: users.displayName, role: roomMembers.role }).from(roomMembers)
      .innerJoin(rooms, eq(rooms.id, roomMembers.roomId)).innerJoin(users, eq(users.id, rooms.ownerId))
      .where(and(eq(roomMembers.userId, c.user.id), eq(roomMembers.status, "active"), sql`${rooms.closedAt} is null`)).orderBy(desc(rooms.createdAt));
    return { items: rows.map((x) => ({ ...publicView(x.r, counts.get(x.r.id) ?? 0, x.owner), role: x.role, code: x.role === "member" && x.r.visibility === "private" ? undefined : x.r.code })) };
  });

  route("POST", "/rooms", async (c) => {
    const b = await c.body(z.object({
      name: z.string().trim().min(2, "نام اتاق کوتاه است.").max(48), environment: z.string().max(24),
      visibility: z.enum(["public", "private"]), maxMembers: z.number().int().min(2).max(24).default(12),
    }));
    const r = await createRoomRow(c.user, b);
    await audit(c.user.id, "room.create", { id: r.id }, c.req);
    return { room: publicView(r, 0) };
  }, { limit: [10, 60_000] });

  route("POST", "/rooms/solo", async (c) => {
    const b = await c.body(z.object({ environment: z.string().max(24) }));
    if (!isEnvId(b.environment)) return fail(400, "محیط نامعتبر است.");
    const [ex] = await db.select().from(rooms).where(and(eq(rooms.ownerId, c.user.id), eq(rooms.isPersonal, true), eq(rooms.environment, b.environment), sql`${rooms.closedAt} is null`));
    if (ex) return { roomId: ex.id };
    const r = await createRoomRow(c.user, { name: `${ENV_META[b.environment as EnvId].name} (شخصی)`, environment: b.environment, visibility: "private", maxMembers: 4, personal: true });
    return { roomId: r.id };
  }, { limit: [20, 60_000] });

  route("POST", "/rooms/join-code", async (c) => {
    const b = await c.body(z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/, "کد دعوت شش نویسه‌ای است.") }));
    rateLimit(`joincode:${c.user.id}`, 10, 60_000);
    const [r] = await db.select().from(rooms).where(and(eq(rooms.code, b.code), sql`${rooms.closedAt} is null`));
    if (!r) return fail(404, "اتاقی با این کد پیدا نشد.");
    const m = await memberOf(r.id, c.user.id);
    if (m?.status === "banned") return fail(403, "شما از این اتاق مسدود شده‌اید.");
    const [bl] = await db.select().from(blocks).where(and(eq(blocks.blockerId, r.ownerId), eq(blocks.blockedId, c.user.id)));
    if (bl) return fail(403, "ورود به این اتاق برای شما ممکن نیست.");
    if (!m) await db.insert(roomMembers).values({ roomId: r.id, userId: c.user.id }).onConflictDoNothing();
    await enterRoom(r, c.user);
    return { roomId: r.id };
  });

  route("POST", "/rooms/:id/join", async (c) => {
    const r = await loadRoom(rid(c.params.id));
    await enterRoom(r, c.user);
    return { roomId: r.id };
  });

  route("GET", "/rooms/:id", async (c) => {
    const roomId = rid(c.params.id);
    const r = await loadRoom(roomId);
    const m = await memberOf(roomId, c.user.id);
    if (!m && r.visibility === "private") return fail(403, "دسترسی ندارید.");
    const members = await db.select({ userId: users.id, name: users.displayName, username: users.username, role: roomMembers.role, status: roomMembers.status, mutedUntil: roomMembers.mutedUntil })
      .from(roomMembers).innerJoin(users, eq(users.id, roomMembers.userId)).where(eq(roomMembers.roomId, roomId)).orderBy(asc(roomMembers.joinedAt));
    const [o] = await db.select({ n: users.displayName }).from(users).where(eq(users.id, r.ownerId));
    return { room: { ...publicView(r, hub.onlineCounts().get(roomId) ?? 0, o?.n), code: m && (m.role !== "member" || r.visibility === "public") ? r.code : undefined }, role: m?.role ?? null, members, timer: r.timer as TimerState };
  });

  route("POST", "/rooms/:id/leave", async (c) => {
    const roomId = rid(c.params.id);
    const m = await memberOf(roomId, c.user.id);
    hub.kick(roomId, c.user.id, "left");
    if (m && m.role !== "owner") await db.delete(roomMembers).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, c.user.id), eq(roomMembers.status, "active")));
    return { ok: true };
  });
  route("POST", "/rooms/:id/exit", async (c) => {
    hub.kick(rid(c.params.id), c.user.id, "left");
    return { ok: true };
  });
  route("DELETE", "/rooms/:id", async (c) => {
    const roomId = rid(c.params.id);
    await requireManager(roomId, c.user.id, true);
    await db.update(rooms).set({ closedAt: new Date() }).where(eq(rooms.id, roomId));
    const mem = await db.select({ u: roomMembers.userId }).from(roomMembers).where(eq(roomMembers.roomId, roomId));
    for (const x of mem) hub.kick(roomId, x.u, "closed");
    await audit(c.user.id, "room.close", { id: roomId }, c.req);
    return { ok: true };
  });

  /* realtime commands */
  route("POST", "/rooms/:id/move", async (c) => {
    const b = await c.body(z.object({ x: z.number().min(-60).max(60), z: z.number().min(-60).max(60), ry: z.number().min(-10).max(10), anim: z.enum(["idle", "walk", "run", "sit"]) }));
    return hub.applyMove(rid(c.params.id), c.user.id, b);
  }, { limit: [1500, 60_000] });
  route("POST", "/rooms/:id/seat", async (c) => {
    const b = await c.body(z.object({ seatId: z.string().max(24) }));
    return hub.sit(rid(c.params.id), c.user.id, b.seatId);
  }, { limit: [60, 60_000] });
  route("POST", "/rooms/:id/stand", async (c) => hub.stand(rid(c.params.id), c.user.id), { limit: [60, 60_000] });
  route("POST", "/rooms/:id/emote", async (c) => {
    await c.body(z.object({ kind: z.literal("wave") }));
    hub.emote(rid(c.params.id), c.user.id, "wave");
    return { ok: true };
  }, { limit: [30, 60_000] });
  route("POST", "/rooms/:id/chat", async (c) => {
    const roomId = rid(c.params.id);
    const b = await c.body(z.object({ body: z.string().trim().min(1).max(500) }));
    rateLimit(`chat:${c.user.id}`, 6, 8000);
    const m = await memberOf(roomId, c.user.id);
    if (!m || m.status !== "active") return fail(403, "عضو اتاق نیستید.");
    if (m.mutedUntil && m.mutedUntil.getTime() > Date.now()) return fail(403, "شما موقتاً در این اتاق بی‌صدا شده‌اید.");
    return hub.chat(roomId, c.user.id, c.user.displayName, b.body);
  }, { limit: [200, 60_000] });

  route("POST", "/rooms/:id/timer", async (c) => {
    const roomId = rid(c.params.id);
    const b = await c.body(z.object({ action: z.enum(["start", "pause", "resume", "reset"]), durationSec: z.number().int().min(60).max(4 * 3600).optional() }));
    await requireManager(roomId, c.user.id);
    const r = await loadRoom(roomId);
    const t = r.timer as TimerState;
    const now = Date.now();
    let n: TimerState = t;
    if (b.action === "start") n = { status: "running", durationSec: b.durationSec ?? t.durationSec, startedAtMs: now, elapsedBeforeMs: 0 };
    else if (b.action === "pause" && t.status === "running") n = { ...t, status: "paused", elapsedBeforeMs: t.elapsedBeforeMs + (now - t.startedAtMs) };
    else if (b.action === "resume" && t.status === "paused") n = { ...t, status: "running", startedAtMs: now };
    else if (b.action === "reset") n = { status: "idle", durationSec: b.durationSec ?? t.durationSec, startedAtMs: 0, elapsedBeforeMs: 0 };
    else return fail(409, "وضعیت تایمر این عملیات را اجازه نمی‌دهد.");
    await db.update(rooms).set({ timer: n }).where(eq(rooms.id, roomId));
    hub.broadcast(roomId, "timer", { timer: n, serverNow: now });
    return { timer: n };
  }, { limit: [30, 60_000] });

  route("GET", "/rooms/:id/messages", async (c) => {
    const roomId = rid(c.params.id);
    const m = await memberOf(roomId, c.user.id);
    if (!m) return fail(403, "دسترسی ندارید.");
    const rows = await db.select({ id: messages.id, userId: messages.userId, name: users.displayName, body: messages.body, at: messages.createdAt })
      .from(messages).innerJoin(users, eq(users.id, messages.userId)).where(eq(messages.roomId, roomId)).orderBy(desc(messages.createdAt)).limit(60);
    return { items: rows.reverse() };
  });

  route("POST", "/rooms/:id/invite", async (c) => {
    const roomId = rid(c.params.id);
    const b = await c.body(z.object({ userId: z.string().uuid() }));
    const r = await loadRoom(roomId);
    const m = await memberOf(roomId, c.user.id);
    if (!m || m.status !== "active") return fail(403, "عضو اتاق نیستید.");
    const { areFriends, isBlockedEitherWay } = await import("./social");
    if (!(await areFriends(c.user.id, b.userId))) return fail(403, "فقط دوستان را می‌توانید دعوت کنید.");
    if (await isBlockedEitherWay(c.user.id, b.userId)) return fail(403, "دعوت ممکن نیست.");
    await db.insert(invitations).values({ kind: "room", targetId: roomId, fromUserId: c.user.id, toUserId: b.userId })
      .onConflictDoUpdate({ target: [invitations.kind, invitations.targetId, invitations.toUserId], set: { status: "pending", createdAt: new Date() } });
    await notify(b.userId, "invite", `دعوت به اتاق «${r.name}»`, `از طرف ${c.user.displayName}`, "/friends");
    return { ok: true };
  }, { limit: [20, 60_000] });

  /* moderation */
  const moderate = (action: "kick" | "ban" | "mute" | "unmute" | "unban" | "promote" | "demote") =>
    route("POST", `/rooms/:id/members/:userId/${action}`, async (c: Ctx) => {
      const roomId = rid(c.params.id);
      const target = rid(c.params.userId);
      const roleChange = action === "promote" || action === "demote";
      const actor = await requireManager(roomId, c.user.id, roleChange);
      const tm = await memberOf(roomId, target);
      if (!tm) return fail(404, "عضو پیدا نشد.");
      if (target === c.user.id) return fail(400, "روی خودتان قابل اجرا نیست.");
      if (tm.role === "owner" || (actor.role === "moderator" && tm.role === "moderator")) return fail(403, "اجازه این کار روی این عضو را ندارید.");
      if (action === "kick") hub.kick(roomId, target, "kicked");
      if (action === "ban") {
        await db.update(roomMembers).set({ status: "banned" }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, target)));
        hub.kick(roomId, target, "banned");
      }
      if (action === "unban") await db.update(roomMembers).set({ status: "active" }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, target)));
      if (action === "mute") await db.update(roomMembers).set({ mutedUntil: new Date(Date.now() + 10 * 60_000) }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, target)));
      if (action === "unmute") await db.update(roomMembers).set({ mutedUntil: null }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, target)));
      if (roleChange) {
        const role = action === "promote" ? "moderator" : "member";
        await db.update(roomMembers).set({ role }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, target)));
        hub.updateRole(roomId, target, role);
      }
      await audit(c.user.id, `room.${action}`, { roomId, target }, c.req);
      return { ok: true };
    }, { limit: [60, 60_000] });
  (["kick", "ban", "mute", "unmute", "unban", "promote", "demote"] as const).forEach(moderate);
}
