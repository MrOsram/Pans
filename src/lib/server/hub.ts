/**
 * Realtime hub for study rooms.
 *
 * Transport: Server-Sent Events (server → client) + authenticated HTTP POST
 * (client → server). The server is authoritative for: room membership, player
 * positions (speed / collision validation), seat reservation (PostgreSQL unique
 * constraints), chat, and the shared timer.
 *
 * Scaling note: room state lives in this process. For multi-instance deployment
 * put a pub/sub layer (Redis / Colyseus) behind `broadcast`.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { messages, roomSeats } from "@/db/schema";
import type { AvatarConfig } from "@/lib/shared/catalog";
import { MAX_SPEED, SIT_REACH, getLayout, pointBlocked, type EnvId, type Layout } from "@/lib/shared/world";
import { HttpError } from "./core";

export type Anim = "idle" | "walk" | "run" | "sit";
export interface PlayerPublic {
  userId: string;
  name: string;
  avatar: AvatarConfig;
  role: string;
  x: number;
  z: number;
  ry: number;
  anim: Anim;
  seatId: string | null;
  online: boolean;
}
interface Player extends PlayerPublic {
  lastMoveAt: number;
  offlineTimer: ReturnType<typeof setTimeout> | null;
  conns: Set<Conn>;
}
export interface Conn {
  id: string;
  userId: string;
  blocked: Set<string>;
  send: (event: string, data: unknown) => void;
  close: () => void;
}
interface RoomRT {
  id: string;
  layout: Layout;
  players: Map<string, Player>;
  dirty: Set<string>;
  loop: ReturnType<typeof setInterval> | null;
}

const g = globalThis as typeof globalThis & { __lalamozHub?: Map<string, RoomRT> };
const rooms = (g.__lalamozHub ??= new Map<string, RoomRT>());
const GRACE_MS = 20_000;
const codeOf = (a: Anim) => ({ idle: 0, walk: 1, run: 2, sit: 3 })[a];

const pub = (p: Player): PlayerPublic => ({
  userId: p.userId, name: p.name, avatar: p.avatar, role: p.role, x: p.x, z: p.z, ry: p.ry, anim: p.anim, seatId: p.seatId, online: p.online,
});

export function broadcast(roomId: string, event: string, data: unknown, except?: string) {
  const rt = rooms.get(roomId);
  if (!rt) return;
  for (const p of rt.players.values()) {
    if (p.userId === except) continue;
    for (const c of p.conns) c.send(event, data);
  }
}

async function getRT(roomId: string, env: EnvId): Promise<RoomRT> {
  let rt = rooms.get(roomId);
  if (rt) return rt;
  // first load in this process → stale seats (from a previous process) are invalid
  await db.delete(roomSeats).where(eq(roomSeats.roomId, roomId));
  rt = rooms.get(roomId);
  if (rt) return rt;
  rt = { id: roomId, layout: getLayout(env), players: new Map(), dirty: new Set(), loop: null };
  rooms.set(roomId, rt);
  return rt;
}

function startLoop(rt: RoomRT) {
  if (rt.loop) return;
  rt.loop = setInterval(() => {
    if (!rt.dirty.size) return;
    const list = [...rt.dirty].map((id) => rt.players.get(id)).filter((p): p is Player => !!p).map((p) => [p.userId, +p.x.toFixed(2), +p.z.toFixed(2), +p.ry.toFixed(2), codeOf(p.anim)]);
    rt.dirty.clear();
    if (list.length) broadcast(rt.id, "pos", { t: Date.now(), list });
  }, 90);
}

function removePlayer(rt: RoomRT, userId: string) {
  const p = rt.players.get(userId);
  if (!p) return;
  if (p.offlineTimer) clearTimeout(p.offlineTimer);
  rt.players.delete(userId);
  void db.delete(roomSeats).where(and(eq(roomSeats.roomId, rt.id), eq(roomSeats.userId, userId))).catch(() => {});
  broadcast(rt.id, "leave", { userId });
  if (!rt.players.size) {
    if (rt.loop) clearInterval(rt.loop);
    rooms.delete(rt.id);
  }
}

export interface ConnectArgs {
  roomId: string;
  env: EnvId;
  user: { id: string; name: string; role: string };
  avatar: AvatarConfig;
  blocked: Set<string>;
  conn: Conn;
  initExtra: Record<string, unknown>;
}

export async function connect(a: ConnectArgs) {
  const rt = await getRT(a.roomId, a.env);
  let p = rt.players.get(a.user.id);
  if (p) {
    if (p.offlineTimer) clearTimeout(p.offlineTimer);
    p.offlineTimer = null;
    p.online = true;
    p.name = a.user.name;
    p.avatar = a.avatar;
    p.role = a.user.role;
    p.conns.add(a.conn);
  } else {
    const spawns = rt.layout.spawns;
    let sp = spawns.find((s) => ![...rt.players.values()].some((o) => Math.hypot(o.x - s.x, o.z - s.z) < 0.9));
    if (!sp) sp = spawns[Math.floor(Math.random() * spawns.length)];
    p = {
      userId: a.user.id, name: a.user.name, avatar: a.avatar, role: a.user.role,
      x: sp.x, z: sp.z, ry: sp.ry, anim: "idle", seatId: null, online: true,
      lastMoveAt: Date.now(), offlineTimer: null, conns: new Set([a.conn]),
    };
    rt.players.set(a.user.id, p);
  }
  startLoop(rt);
  const seats: Record<string, string> = {};
  for (const o of rt.players.values()) if (o.seatId) seats[o.seatId] = o.userId;
  a.conn.send("init", {
    serverNow: Date.now(),
    you: a.user.id,
    env: a.env,
    players: [...rt.players.values()].map(pub),
    seats,
    blocked: [...a.blocked],
    ...a.initExtra,
  });
  broadcast(rt.id, "join", pub(p), a.user.id);
}

export function disconnect(roomId: string, userId: string, conn: Conn) {
  const rt = rooms.get(roomId);
  const p = rt?.players.get(userId);
  if (!rt || !p) return;
  p.conns.delete(conn);
  if (p.conns.size) return;
  p.online = false;
  broadcast(roomId, "presence", { userId, online: false });
  p.offlineTimer = setTimeout(() => removePlayer(rt, userId), GRACE_MS);
}

export function kick(roomId: string, userId: string, reason: string) {
  const rt = rooms.get(roomId);
  const p = rt?.players.get(userId);
  if (!rt || !p) return;
  for (const c of p.conns) {
    c.send("kicked", { reason });
    c.close();
  }
  removePlayer(rt, userId);
}

export function applyMove(roomId: string, userId: string, m: { x: number; z: number; ry: number; anim: Anim }) {
  const rt = rooms.get(roomId);
  const p = rt?.players.get(userId);
  if (!rt || !p) throw new HttpError(409, "ابتدا به اتاق متصل شوید.");
  if (p.seatId) return { ok: false, x: p.x, z: p.z, seated: true };
  const now = Date.now();
  const dt = Math.max(30, Math.min(2000, now - p.lastMoveAt));
  p.lastMoveAt = now;
  const allowed = (MAX_SPEED * 1.6 * dt) / 1000 + 0.5;
  const dist = Math.hypot(m.x - p.x, m.z - p.z);
  if (dist > allowed || pointBlocked(rt.layout, m.x, m.z, 0.2)) {
    for (const c of p.conns) c.send("correct", { x: p.x, z: p.z });
    return { ok: false, x: p.x, z: p.z };
  }
  p.x = m.x;
  p.z = m.z;
  p.ry = m.ry;
  p.anim = m.anim === "sit" ? "idle" : m.anim;
  rt.dirty.add(userId);
  return { ok: true, x: p.x, z: p.z };
}

export async function sit(roomId: string, userId: string, seatId: string) {
  const rt = rooms.get(roomId);
  const p = rt?.players.get(userId);
  if (!rt || !p) throw new HttpError(409, "ابتدا به اتاق متصل شوید.");
  if (p.seatId) throw new HttpError(409, "هم‌اکنون نشسته‌اید.");
  const seat = rt.layout.seats.find((s) => s.id === seatId);
  if (!seat) throw new HttpError(404, "صندلی پیدا نشد.");
  if (Math.hypot(seat.x - p.x, seat.z - p.z) > SIT_REACH) throw new HttpError(400, "برای نشستن به صندلی نزدیک‌تر شوید.");
  for (const o of rt.players.values()) if (o.seatId === seatId) throw new HttpError(409, "این صندلی اشغال است.");
  await db.delete(roomSeats).where(and(eq(roomSeats.roomId, roomId), eq(roomSeats.userId, userId)));
  const ins = await db.insert(roomSeats).values({ roomId, seatId, userId }).onConflictDoNothing().returning({ s: roomSeats.seatId });
  if (!ins.length) throw new HttpError(409, "این صندلی اشغال است.");
  p.seatId = seatId;
  p.x = seat.x;
  p.z = seat.z;
  p.ry = seat.ry;
  p.anim = "sit";
  rt.dirty.delete(userId);
  broadcast(roomId, "seat", { userId, seatId, x: seat.x, z: seat.z, ry: seat.ry });
  return { seatId };
}

export async function stand(roomId: string, userId: string) {
  const rt = rooms.get(roomId);
  const p = rt?.players.get(userId);
  if (!rt || !p) throw new HttpError(409, "ابتدا به اتاق متصل شوید.");
  if (!p.seatId) return { seatId: null };
  const seat = rt.layout.seats.find((s) => s.id === p.seatId);
  await db.delete(roomSeats).where(and(eq(roomSeats.roomId, roomId), eq(roomSeats.userId, userId)));
  p.seatId = null;
  p.anim = "idle";
  if (seat && !pointBlocked(rt.layout, seat.standX, seat.standZ)) {
    p.x = seat.standX;
    p.z = seat.standZ;
  }
  p.lastMoveAt = Date.now();
  broadcast(roomId, "seat", { userId, seatId: null, x: p.x, z: p.z, ry: p.ry });
  return { seatId: null };
}

export function emote(roomId: string, userId: string, kind: "wave") {
  const rt = rooms.get(roomId);
  if (!rt?.players.has(userId)) throw new HttpError(409, "ابتدا به اتاق متصل شوید.");
  broadcast(roomId, "emote", { userId, kind });
}

export async function chat(roomId: string, userId: string, name: string, body: string) {
  const rt = rooms.get(roomId);
  if (!rt?.players.has(userId)) throw new HttpError(409, "ابتدا به اتاق متصل شوید.");
  const [row] = await db.insert(messages).values({ roomId, userId, body }).returning({ id: messages.id, createdAt: messages.createdAt });
  const msg = { id: row.id, userId, name, body, at: row.createdAt.getTime() };
  for (const p of rt.players.values()) {
    if (p.userId !== userId && p.conns.size && [...p.conns][0].blocked.has(userId)) continue;
    for (const c of p.conns) c.send("chat", msg);
  }
  return msg;
}

export function onlineCounts() {
  const out = new Map<string, number>();
  for (const [id, rt] of rooms) out.set(id, [...rt.players.values()].filter((p) => p.online).length);
  return out;
}
export function isOnlineGlobally(userId: string) {
  for (const rt of rooms.values()) if (rt.players.get(userId)?.online) return true;
  return false;
}
export function currentRoomOf(userId: string) {
  for (const rt of rooms.values()) if (rt.players.get(userId)?.online) return rt.id;
  return null;
}
export function updateBlockedFor(roomId: string, userId: string, blocked: string[]) {
  const p = rooms.get(roomId)?.players.get(userId);
  if (!p) return;
  for (const c of p.conns) {
    c.blocked.clear();
    for (const b of blocked) c.blocked.add(b);
    c.send("blocked", { blocked });
  }
}
export function updateAvatar(userId: string, avatar: AvatarConfig) {
  for (const rt of rooms.values()) {
    const p = rt.players.get(userId);
    if (p) {
      p.avatar = avatar;
      broadcast(rt.id, "avatar", { userId, avatar });
    }
  }
}
export function updateRole(roomId: string, userId: string, role: string) {
  const p = rooms.get(roomId)?.players.get(userId);
  if (p) {
    p.role = role;
    broadcast(roomId, "role", { userId, role });
  }
}
