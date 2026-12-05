import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  blocks, friendships, invitations, parties, partyMembers, profiles, reports, roomMembers, rooms, users,
} from "@/db/schema";
import { levelFromXp } from "@/lib/shared/catalog";
import { audit, fail, notify } from "../core";
import { checkAchievements } from "../economy";
import * as hub from "../hub";
import { route, uuidSchema } from "../router";
import { acceptRoomInvite, createRoomRow } from "./rooms";

const ONLINE_MS = 70_000;
const uid = (v: string) => uuidSchema.parse(v);

export async function isBlockedEitherWay(a: string, b: string) {
  const r = await db.select({ x: blocks.blockerId }).from(blocks).where(or(and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)), and(eq(blocks.blockerId, b), eq(blocks.blockedId, a))));
  return r.length > 0;
}
export async function areFriends(a: string, b: string) {
  const r = await db.select({ id: friendships.id }).from(friendships).where(and(eq(friendships.status, "accepted"),
    or(and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)), and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a)))));
  return r.length > 0;
}

type UserRow = { id: string; username: string; displayName: string; xp: number; lastSeenAt: Date | null; showOnline: boolean | null };
function presence(u: UserRow) {
  const online = !!u.showOnline && !!u.lastSeenAt && Date.now() - u.lastSeenAt.getTime() < ONLINE_MS;
  const roomId = online ? hub.currentRoomOf(u.id) : null;
  return { id: u.id, username: u.username, displayName: u.displayName, level: levelFromXp(u.xp), online, roomId };
}
const userCols = { id: users.id, username: users.username, displayName: users.displayName, xp: users.xp, lastSeenAt: users.lastSeenAt, showOnline: profiles.showOnline };

export function register() {
  route("GET", "/users/search", async (c) => {
    const q = (c.query.get("q") ?? "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);
    if (q.length < 2) return { items: [] };
    const rows = await db.select({ ...userCols, isPrivate: profiles.isPrivate }).from(users).innerJoin(profiles, eq(profiles.userId, users.id))
      .where(and(ne(users.id, c.user.id), sql`lower(${users.username}) like ${q + "%"}`,
        sql`not exists (select 1 from blocks b where (b.blocker_id = ${users.id} and b.blocked_id = ${c.user.id}) or (b.blocker_id = ${c.user.id} and b.blocked_id = ${users.id}))`))
      .limit(10);
    return { items: rows.filter((r) => !r.isPrivate || r.username.toLowerCase() === q).map(presence) };
  }, { limit: [40, 60_000] });

  route("GET", "/friends", async (c) => {
    const me = c.user.id;
    const rows = await db.select().from(friendships).where(or(eq(friendships.requesterId, me), eq(friendships.addresseeId, me)));
    const otherIds = rows.map((r) => (r.requesterId === me ? r.addresseeId : r.requesterId));
    const people = otherIds.length
      ? await db.select(userCols).from(users).innerJoin(profiles, eq(profiles.userId, users.id)).where(inArray(users.id, otherIds))
      : [];
    const byId = new Map(people.map((p) => [p.id, presence(p)]));
    const pubRooms = await db.select({ id: rooms.id, name: rooms.name, visibility: rooms.visibility }).from(rooms).where(sql`${rooms.closedAt} is null`);
    const roomMap = new Map(pubRooms.map((r) => [r.id, r]));
    const decorate = (id: string) => {
      const p = byId.get(id)!;
      const r = p.roomId ? roomMap.get(p.roomId) : undefined;
      return { ...p, room: r && r.visibility === "public" ? { id: r.id, name: r.name } : null };
    };
    const blockedRows = await db.select({ id: users.id, username: users.username, displayName: users.displayName }).from(blocks).innerJoin(users, eq(users.id, blocks.blockedId)).where(eq(blocks.blockerId, me));
    return {
      friends: rows.filter((r) => r.status === "accepted").map((r) => decorate(r.requesterId === me ? r.addresseeId : r.requesterId)).sort((a, b) => Number(b.online) - Number(a.online)),
      incoming: rows.filter((r) => r.status === "pending" && r.addresseeId === me).map((r) => ({ requestId: r.id, ...decorate(r.requesterId) })),
      outgoing: rows.filter((r) => r.status === "pending" && r.requesterId === me).map((r) => ({ requestId: r.id, ...decorate(r.addresseeId) })),
      blocked: blockedRows,
    };
  });

  route("POST", "/friends/request", async (c) => {
    const b = await c.body(z.object({ username: z.string().trim().min(2).max(24) }));
    const [t] = await db.select({ id: users.id, allow: profiles.allowFriendRequests }).from(users).innerJoin(profiles, eq(profiles.userId, users.id)).where(sql`lower(${users.username}) = ${b.username.toLowerCase()}`);
    if (!t) return fail(404, "کاربری با این نام پیدا نشد.");
    if (t.id === c.user.id) return fail(400, "نمی‌توانید به خودتان درخواست دهید.");
    if (await isBlockedEitherWay(c.user.id, t.id)) return fail(403, "ارسال درخواست به این کاربر ممکن نیست.");
    if (!t.allow) return fail(403, "این کاربر درخواست دوستی نمی‌پذیرد.");
    const [ex] = await db.select().from(friendships).where(or(and(eq(friendships.requesterId, c.user.id), eq(friendships.addresseeId, t.id)), and(eq(friendships.requesterId, t.id), eq(friendships.addresseeId, c.user.id))));
    if (ex) {
      if (ex.status === "accepted") return fail(409, "از قبل دوست هستید.");
      if (ex.requesterId === c.user.id) return fail(409, "درخواست قبلاً ارسال شده است.");
      await db.update(friendships).set({ status: "accepted" }).where(eq(friendships.id, ex.id));
      await notify(t.id, "friend", `${c.user.displayName} درخواست شما را پذیرفت`, "", "/friends");
      await checkAchievements(c.user.id); await checkAchievements(t.id);
      return { status: "accepted" };
    }
    await db.insert(friendships).values({ requesterId: c.user.id, addresseeId: t.id });
    await notify(t.id, "friend", `${c.user.displayName} درخواست دوستی فرستاد`, `@${c.user.username}`, "/friends");
    return { status: "pending" };
  }, { limit: [15, 60_000] });

  route("POST", "/friends/:id/accept", async (c) => {
    const [f] = await db.update(friendships).set({ status: "accepted" })
      .where(and(eq(friendships.id, uid(c.params.id)), eq(friendships.addresseeId, c.user.id), eq(friendships.status, "pending"))).returning();
    if (!f) return fail(404, "درخواست پیدا نشد.");
    await notify(f.requesterId, "friend", `${c.user.displayName} درخواست شما را پذیرفت`, "", "/friends");
    await checkAchievements(c.user.id); await checkAchievements(f.requesterId);
    return { ok: true };
  });
  route("POST", "/friends/:id/decline", async (c) => {
    await db.delete(friendships).where(and(eq(friendships.id, uid(c.params.id)), or(eq(friendships.addresseeId, c.user.id), eq(friendships.requesterId, c.user.id)), eq(friendships.status, "pending")));
    return { ok: true };
  });
  route("DELETE", "/friends/:userId", async (c) => {
    const o = uid(c.params.userId);
    await db.delete(friendships).where(or(and(eq(friendships.requesterId, c.user.id), eq(friendships.addresseeId, o)), and(eq(friendships.requesterId, o), eq(friendships.addresseeId, c.user.id))));
    return { ok: true };
  });

  /* blocking */
  route("POST", "/blocks", async (c) => {
    const b = await c.body(z.object({ userId: z.string().uuid() }));
    if (b.userId === c.user.id) return fail(400, "نمی‌توانید خودتان را مسدود کنید.");
    await db.insert(blocks).values({ blockerId: c.user.id, blockedId: b.userId }).onConflictDoNothing();
    await db.delete(friendships).where(or(and(eq(friendships.requesterId, c.user.id), eq(friendships.addresseeId, b.userId)), and(eq(friendships.requesterId, b.userId), eq(friendships.addresseeId, c.user.id))));
    await audit(c.user.id, "user.block", { target: b.userId }, c.req);
    await pushBlocked(c.user.id);
    return { ok: true };
  });
  route("DELETE", "/blocks/:userId", async (c) => {
    await db.delete(blocks).where(and(eq(blocks.blockerId, c.user.id), eq(blocks.blockedId, uid(c.params.userId))));
    await pushBlocked(c.user.id);
    return { ok: true };
  });

  /* reporting */
  route("POST", "/reports", async (c) => {
    const b = await c.body(z.object({ targetUserId: z.string().uuid(), roomId: z.string().uuid().nullish(), reason: z.string().trim().min(5, "دلیل گزارش را کامل‌تر بنویسید.").max(300) }));
    if (b.targetUserId === c.user.id) return fail(400, "گزارش خود امکان‌پذیر نیست.");
    await db.insert(reports).values({ reporterId: c.user.id, targetUserId: b.targetUserId, roomId: b.roomId ?? null, reason: b.reason });
    await audit(c.user.id, "report.create", { target: b.targetUserId }, c.req);
    return { ok: true };
  }, { limit: [8, 60_000] });

  /* invitations */
  route("GET", "/invitations", async (c) => {
    const r = await db.execute(sql`
      select i.id, i.kind, i.target_id as "targetId", i.created_at as "createdAt", u.display_name as "from",
             case when i.kind = 'room' then (select name from rooms where id = i.target_id) else (select name from parties where id = i.target_id) end as "targetName"
      from invitations i join users u on u.id = i.from_user_id
      where i.to_user_id = ${c.user.id} and i.status = 'pending' order by i.created_at desc limit 30`);
    return { items: r.rows };
  });
  route("POST", "/invitations/:id/accept", async (c) => {
    const [inv] = await db.update(invitations).set({ status: "accepted" })
      .where(and(eq(invitations.id, uid(c.params.id)), eq(invitations.toUserId, c.user.id), eq(invitations.status, "pending"))).returning();
    if (!inv) return fail(404, "دعوت‌نامه پیدا نشد.");
    if (inv.kind === "party") await db.insert(partyMembers).values({ partyId: inv.targetId, userId: c.user.id }).onConflictDoNothing();
    else await acceptRoomInvite(inv.targetId, c.user.id);
    return { kind: inv.kind, targetId: inv.targetId };
  });
  route("POST", "/invitations/:id/decline", async (c) => {
    await db.update(invitations).set({ status: "declined" }).where(and(eq(invitations.id, uid(c.params.id)), eq(invitations.toUserId, c.user.id)));
    return { ok: true };
  });

  /* parties */
  route("GET", "/parties", async (c) => {
    const mine = await db.select({ p: parties }).from(partyMembers).innerJoin(parties, eq(parties.id, partyMembers.partyId)).where(eq(partyMembers.userId, c.user.id));
    const out = [];
    for (const { p } of mine) {
      const ms = await db.select(userCols).from(partyMembers).innerJoin(users, eq(users.id, partyMembers.userId)).innerJoin(profiles, eq(profiles.userId, users.id)).where(eq(partyMembers.partyId, p.id));
      let room = null;
      if (p.roomId) {
        const [r] = await db.select({ id: rooms.id, name: rooms.name, closedAt: rooms.closedAt }).from(rooms).where(eq(rooms.id, p.roomId));
        if (r && !r.closedAt) room = { id: r.id, name: r.name };
      }
      out.push({ id: p.id, name: p.name, leaderId: p.leaderId, room, members: ms.map(presence) });
    }
    return { items: out };
  });
  route("POST", "/parties", async (c) => {
    const b = await c.body(z.object({ name: z.string().trim().min(2, "نام پارتی کوتاه است.").max(40) }));
    const [n] = await db.select({ n: sql<number>`count(*)` }).from(parties).where(eq(parties.leaderId, c.user.id));
    if (Number(n.n) >= 5) return fail(400, "حداکثر ۵ پارتی می‌توانید داشته باشید.");
    const [p] = await db.insert(parties).values({ name: b.name, leaderId: c.user.id }).returning();
    await db.insert(partyMembers).values({ partyId: p.id, userId: c.user.id });
    return { item: p };
  });
  async function leaderParty(partyId: string, userId: string) {
    const [p] = await db.select().from(parties).where(and(eq(parties.id, partyId), eq(parties.leaderId, userId)));
    if (!p) return fail(403, "فقط رهبر پارتی مجاز به این کار است.");
    return p;
  }
  route("POST", "/parties/:id/invite", async (c) => {
    const b = await c.body(z.object({ userId: z.string().uuid() }));
    const p = await leaderParty(uid(c.params.id), c.user.id);
    if (!(await areFriends(c.user.id, b.userId))) return fail(403, "فقط دوستان را می‌توانید دعوت کنید.");
    if (await isBlockedEitherWay(c.user.id, b.userId)) return fail(403, "دعوت ممکن نیست.");
    const [m] = await db.select().from(partyMembers).where(and(eq(partyMembers.partyId, p.id), eq(partyMembers.userId, b.userId)));
    if (m) return fail(409, "این کاربر عضو پارتی است.");
    await db.insert(invitations).values({ kind: "party", targetId: p.id, fromUserId: c.user.id, toUserId: b.userId })
      .onConflictDoUpdate({ target: [invitations.kind, invitations.targetId, invitations.toUserId], set: { status: "pending", createdAt: new Date() } });
    await notify(b.userId, "invite", `دعوت به پارتی «${p.name}»`, `از طرف ${c.user.displayName}`, "/friends");
    return { ok: true };
  }, { limit: [20, 60_000] });
  route("POST", "/parties/:id/leave", async (c) => {
    const pid = uid(c.params.id);
    await db.delete(partyMembers).where(and(eq(partyMembers.partyId, pid), eq(partyMembers.userId, c.user.id)));
    const left = await db.select().from(partyMembers).where(eq(partyMembers.partyId, pid)).orderBy(partyMembers.joinedAt);
    const [p] = await db.select().from(parties).where(eq(parties.id, pid));
    if (!left.length) await db.delete(parties).where(eq(parties.id, pid));
    else if (p?.leaderId === c.user.id) await db.update(parties).set({ leaderId: left[0].userId }).where(eq(parties.id, pid));
    return { ok: true };
  });
  route("POST", "/parties/:id/kick/:userId", async (c) => {
    const p = await leaderParty(uid(c.params.id), c.user.id);
    const t = uid(c.params.userId);
    if (t === c.user.id) return fail(400, "نمی‌توانید خودتان را حذف کنید.");
    await db.delete(partyMembers).where(and(eq(partyMembers.partyId, p.id), eq(partyMembers.userId, t)));
    return { ok: true };
  });
  route("DELETE", "/parties/:id", async (c) => {
    const p = await leaderParty(uid(c.params.id), c.user.id);
    await db.delete(parties).where(eq(parties.id, p.id));
    return { ok: true };
  });
  route("POST", "/parties/:id/room", async (c) => {
    const b = await c.body(z.object({ environment: z.string().max(24) }));
    const p = await leaderParty(uid(c.params.id), c.user.id);
    if (p.roomId) {
      const [r] = await db.select().from(rooms).where(and(eq(rooms.id, p.roomId), sql`${rooms.closedAt} is null`));
      if (r) return { roomId: r.id };
    }
    const room = await createRoomRow(c.user, { name: `پارتی ${p.name}`, environment: b.environment, visibility: "private", maxMembers: 12 });
    await db.update(parties).set({ roomId: room.id }).where(eq(parties.id, p.id));
    const members = await db.select({ u: partyMembers.userId }).from(partyMembers).where(eq(partyMembers.partyId, p.id));
    for (const m of members) {
      if (m.u === c.user.id) continue;
      await db.insert(roomMembers).values({ roomId: room.id, userId: m.u }).onConflictDoNothing();
      await notify(m.u, "invite", `اتاق پارتی «${p.name}» باز شد`, `${c.user.displayName} شما را به مطالعه گروهی دعوت می‌کند`, `/rooms/view/?id=${room.id}`);
    }
    return { roomId: room.id };
  });
  void desc;
}

async function pushBlocked(userId: string) {
  const rows = await db.select({ b: blocks.blockedId }).from(blocks).where(eq(blocks.blockerId, userId));
  const list = rows.map((r) => r.b);
  const rid = hub.currentRoomOf(userId);
  if (rid) hub.updateBlockedFor(rid, userId, list);
}
