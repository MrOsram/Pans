/**
 * Client-side realtime hub for the static build.
 *
 * In the server build this role is played by `src/lib/server/hub.ts`
 * (SSE + HTTP POST). Here a lightweight in-browser hub keeps the same event
 * contract (`init`, `join`, `leave`, `pos`, `seat`, `chat`, `timer`, …) so the
 * 3D room component works without a server. A couple of gentle NPCs keep the
 * public rooms alive.
 */
import { DEFAULT_AVATAR, type AvatarConfig } from "@/lib/shared/catalog";
import { getLayout, isEnvId, pointBlocked, type EnvId, type Layout } from "@/lib/shared/world";
import { state, currentUser, type Room } from "./store";

export type Anim = "idle" | "walk" | "run" | "sit";
interface Player {
  userId: string;
  name: string;
  role: string;
  avatar: AvatarConfig;
  x: number;
  z: number;
  ry: number;
  anim: Anim;
  seatId: string | null;
  online: boolean;
  bot: boolean;
  target: { x: number; z: number } | null;
}
type Listener = (event: string, data: unknown) => void;

interface Hub {
  id: string;
  env: EnvId;
  layout: Layout;
  players: Map<string, Player>;
  listeners: Set<Listener>;
  loop: ReturnType<typeof setInterval> | null;
  chatter: ReturnType<typeof setTimeout> | null;
}

const hubs = new Map<string, Hub>();
const ANIM_CODE: Record<Anim, number> = { idle: 0, walk: 1, run: 2, sit: 3 };
const BOT_POOL: { name: string; avatar: Partial<AvatarConfig> }[] = [
  { name: "نیلوفر", avatar: { hair: "long", hairColor: "#5a3a22", topColor: "#A99BE8" } },
  { name: "آرش", avatar: { hair: "short", hairColor: "#16110e", topColor: "#8AC8AC" } },
  { name: "بهار", avatar: { hair: "bun", hairColor: "#9a6a3a", topColor: "#E9959E" } },
  { name: "کیان", avatar: { hair: "curly", hairColor: "#2b1e18", topColor: "#DFC184" } },
];
const BOT_LINES = [
  "سلام! من هم اینجا مطالعه می‌کنم 🌙",
  "این محیط واقعاً آرام است.",
  "۲۵ دقیقه بعد استراحت کنیم؟",
  "من روی ژنتیک کار می‌کنم، شما چطور؟",
  "کتابخانه بزرگ همیشه جای خوبی برای تمرکز است.",
];

const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const nowMs = () => Date.now();

function send(hub: Hub, event: string, data: unknown) {
  for (const l of hub.listeners) {
    try {
      l(event, data);
    } catch {
      /* a broken listener must never break the hub */
    }
  }
}

export function broadcast(roomId: string, event: string, data: unknown) {
  const hub = hubs.get(roomId);
  if (hub) send(hub, event, data);
}

export const onlineCounts = () => {
  const out = new Map<string, number>();
  for (const [id, hub] of hubs) out.set(id, [...hub.players.values()].filter((p) => p.online && !p.bot).length);
  return out;
};

export function currentRoomOf(userId: string): string | null {
  for (const hub of hubs.values()) {
    const p = hub.players.get(userId);
    if (p?.online && !p.bot) return hub.id;
  }
  return null;
}

const publicPlayer = (p: Player) => ({
  userId: p.userId, name: p.name, avatar: p.avatar, role: p.role,
  x: p.x, z: p.z, ry: p.ry, anim: p.anim, seatId: p.seatId, online: p.online,
});

function freeSpawn(layout: Layout, players: Map<string, Player>) {
  const free = layout.spawns.find((s) => ![...players.values()].some((o) => Math.hypot(o.x - s.x, o.z - s.z) < 0.9));
  return free ?? pick(layout.spawns);
}

function ensureBots(hub: Hub) {
  if (hub.players.size) return;
  const count = 2;
  for (let i = 0; i < count; i++) {
    const persona = BOT_POOL[(hash(hub.id) + i) % BOT_POOL.length];
    const sp = freeSpawn(hub.layout, hub.players);
    const seat = hub.layout.seats[(hash(hub.id) + i * 3) % hub.layout.seats.length];
    const sit = i === 0 && seat && ![...hub.players.values()].some((p) => p.seatId === seat.id);
    hub.players.set(`bot-${hub.id.slice(-4)}-${i}`, {
      userId: `bot-${hub.id.slice(-4)}-${i}`,
      name: persona.name,
      role: "member",
      avatar: { ...DEFAULT_AVATAR, ...persona.avatar },
      x: sit ? seat.x : sp.x,
      z: sit ? seat.z : sp.z,
      ry: sit ? seat.ry : sp.ry,
      anim: sit ? "sit" : "idle",
      seatId: sit ? seat.id : null,
      online: true,
      bot: true,
      target: null,
    });
  }
}

const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7);

function seatsOf(hub: Hub) {
  const seats: Record<string, string> = {};
  for (const p of hub.players.values()) if (p.seatId) seats[p.seatId] = p.userId;
  return seats;
}

function startLoop(hub: Hub) {
  if (hub.loop) return;
  hub.loop = setInterval(() => {
    const t = nowMs();
    for (const p of hub.players.values()) {
      if (!p.bot || p.seatId || !p.online) continue;
      if (!p.target || Math.hypot(p.target.x - p.x, p.target.z - p.z) < 0.25) {
        for (let i = 0; i < 8; i++) {
          const x = (Math.random() * 2 - 1) * (hub.layout.hx - 1.6);
          const z = (Math.random() * 2 - 1) * (hub.layout.hz - 1.6);
          if (!pointBlocked(hub.layout, x, z, 0.35)) {
            p.target = { x, z };
            break;
          }
        }
      }
      if (!p.target) continue;
      const dx = p.target.x - p.x;
      const dz = p.target.z - p.z;
      const dist = Math.hypot(dx, dz);
      const step = 0.9 * 0.16;
      if (dist <= step) {
        p.x = p.target.x;
        p.z = p.target.z;
        p.target = null;
        p.anim = "idle";
      } else {
        const nx = p.x + (dx / dist) * step;
        const nz = p.z + (dz / dist) * step;
        if (pointBlocked(hub.layout, nx, nz, 0.3)) {
          p.target = null;
          p.anim = "idle";
        } else {
          p.x = nx;
          p.z = nz;
          p.ry = Math.atan2(dx, dz);
          p.anim = "walk";
        }
      }
    }
    const list = [...hub.players.values()]
      .filter((p) => p.online && !p.seatId)
      .map((p) => [p.userId, +p.x.toFixed(2), +p.z.toFixed(2), +p.ry.toFixed(2), ANIM_CODE[p.anim]]);
    if (list.length) send(hub, "pos", { t, list });
  }, 160);
}

function scheduleChatter(hub: Hub) {
  if (hub.chatter) return;
  const tick = () => {
    const bots = [...hub.players.values()].filter((p) => p.bot);
    if (bots.length && hub.listeners.size) {
      const bot = pick(bots);
      const text = pick(BOT_LINES);
      const s = state();
      const msg = { id: `bot-${nowMs()}`, roomId: hub.id, userId: bot.userId, body: text, createdAt: new Date().toISOString() };
      s.messages.push(msg);
      for (const l of hub.listeners) {
        try {
          l("chat", { id: msg.id, userId: bot.userId, name: bot.name, body: text, at: nowMs() });
        } catch {
          /* ignore */
        }
      }
    }
    hub.chatter = setTimeout(tick, 55_000 + Math.random() * 40_000);
  };
  hub.chatter = setTimeout(tick, 70_000);
}

function stopLoopIfEmpty(hub: Hub) {
  if (hub.listeners.size) return;
  if (hub.loop) clearInterval(hub.loop);
  if (hub.chatter) clearTimeout(hub.chatter);
  hub.loop = null;
  hub.chatter = null;
  hubs.delete(hub.id);
}

function getHub(room: Room): Hub {
  let hub = hubs.get(room.id);
  if (hub) return hub;
  const env = isEnvId(room.environment) ? room.environment : "grand_library";
  hub = { id: room.id, env, layout: getLayout(env), players: new Map(), listeners: new Set(), loop: null, chatter: null };
  hubs.set(room.id, hub);
  ensureBots(hub);
  return hub;
}

function addPlayer(hub: Hub, user: { id: string; displayName: string; avatar: AvatarConfig }, role: string) {
  let p = hub.players.get(user.id);
  if (p) {
    p.online = true;
    p.name = user.displayName;
    p.avatar = user.avatar;
    p.role = role;
    return { player: p, joined: false };
  }
  const sp = freeSpawn(hub.layout, hub.players);
  p = {
    userId: user.id, name: user.displayName, role, avatar: user.avatar,
    x: sp.x, z: sp.z, ry: sp.ry, anim: "idle", seatId: null, online: true, bot: false, target: null,
  };
  hub.players.set(user.id, p);
  return { player: p, joined: true };
}

export interface RoomStream {
  readyState: number;
  onopen: ((ev?: unknown) => void) | null;
  onerror: ((ev?: unknown) => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  addEventListener(type: string, cb: (ev: { data: string }) => void): void;
  close(): void;
}

/** Mirrors the browser EventSource surface used by the room component. */
export function openRoomStream(roomId: string): RoomStream {
  const handlers = new Map<string, ((ev: { data: string }) => void)[]>();
  const stream: RoomStream = {
    readyState: 0,
    onopen: null,
    onerror: null,
    onmessage: null,
    addEventListener(type, cb) {
      handlers.set(type, [...(handlers.get(type) ?? []), cb]);
    },
    close() {
      stream.readyState = 2;
      cleanup();
    },
  };
  const listeners: Listener[] = [];
  let closed = false;
  let hub: Hub | null = null;

  const deliver: Listener = (event, data) => {
    const payload = { data: JSON.stringify(data) };
    if (event === "message") stream.onmessage?.(payload);
    for (const cb of handlers.get(event) ?? []) cb(payload);
  };
  listeners.push(deliver);

  const cleanup = () => {
    if (closed) return;
    closed = true;
    const s = state();
    const user = currentUser();
    if (hub && user) {
      const p = hub.players.get(user.id);
      if (p) {
        p.online = false;
        p.seatId = null;
        send(hub, "leave", { userId: user.id });
        hub.players.delete(user.id);
      }
      hub.listeners.delete(deliver);
      stopLoopIfEmpty(hub);
    }
    void s;
  };

  setTimeout(() => {
    if (closed) return;
    const s = state();
    const user = currentUser();
    const room = s.rooms.find((r) => r.id === roomId);
    if (!user || !room) {
      stream.readyState = 2;
      stream.onerror?.({});
      return;
    }
    const member = s.roomMembers.find((m) => m.roomId === roomId && m.userId === user.id && m.status === "active");
    if (!member) {
      stream.readyState = 2;
      stream.onerror?.({});
      return;
    }
    hub = getHub(room);
    const { player, joined } = addPlayer(hub, { id: user.id, displayName: user.displayName, avatar: user.avatar }, member.role);
    hub.listeners.add(deliver);
    startLoop(hub);
    scheduleChatter(hub);
    stream.readyState = 1;
    stream.onopen?.({});

    const nameOf = (id: string) => s.users[id]?.displayName ?? hub?.players.get(id)?.name ?? "کاربر";
    const messages = s.messages
      .filter((m) => m.roomId === roomId)
      .slice(-40)
      .map((m) => ({ id: m.id, userId: m.userId, name: nameOf(m.userId), body: m.body, at: new Date(m.createdAt).getTime() }));
    const blocked = s.blocks.filter((b) => b.blockerId === user.id).map((b) => b.blockedId);
    const members = s.roomMembers
      .filter((m) => m.roomId === roomId && m.status === "active")
      .map((m) => ({ userId: m.userId, name: nameOf(m.userId), role: m.role, status: m.status }));

    deliver("init", {
      serverNow: Date.now(),
      you: user.id,
      env: hub.env,
      players: [...hub.players.values()].map(publicPlayer),
      seats: seatsOf(hub),
      blocked,
      room: {
        id: room.id,
        name: room.name,
        code: member.role === "member" && room.visibility === "private" ? undefined : room.code,
        visibility: room.visibility,
        ownerId: room.ownerId,
      },
      role: member.role,
      timer: room.timer,
      messages,
      members,
    });
    if (joined) send(hub, "join", publicPlayer(player));
    void player;
  }, 0);

  return stream;
}

/* ───────────────────── commands (called by the demo backend) ───────────────────── */

export function chat(roomId: string, userId: string, name: string, body: string) {
  const s = state();
  const hub = hubs.get(roomId);
  const msg = { id: `m-${nowMs()}-${Math.floor(Math.random() * 1e4)}`, roomId, userId, body, createdAt: new Date().toISOString() };
  s.messages.push(msg);
  const event = { id: msg.id, userId, name, body, at: nowMs() };
  if (hub) {
    const player = hub.players.get(userId);
    if (player) player.name = name;
    send(hub!, "chat", event);
  }
  return event;
}

export function seat(roomId: string, userId: string, seatId: string) {
  const hub = hubs.get(roomId);
  const p = hub?.players.get(userId);
  if (!hub || !p) throw Object.assign(new Error("ابتدا به اتاق متصل شوید."), { status: 409 });
  const seat = hub.layout.seats.find((x) => x.id === seatId);
  if (!seat) throw Object.assign(new Error("صندلی پیدا نشد."), { status: 404 });
  for (const o of hub.players.values()) {
    if (o.userId !== userId && o.seatId === seatId) throw Object.assign(new Error("این صندلی اشغال است."), { status: 409 });
  }
  p.seatId = seatId;
  p.x = seat.x;
  p.z = seat.z;
  p.ry = seat.ry;
  p.anim = "sit";
  send(hub, "seat", { userId, seatId, x: seat.x, z: seat.z, ry: seat.ry });
  return { seatId };
}

export function stand(roomId: string, userId: string) {
  const hub = hubs.get(roomId);
  const p = hub?.players.get(userId);
  if (!hub || !p) throw Object.assign(new Error("ابتدا به اتاق متصل شوید."), { status: 409 });
  const seat = hub.layout.seats.find((x) => x.id === p.seatId);
  p.seatId = null;
  p.anim = "idle";
  if (seat && !pointBlocked(hub.layout, seat.standX, seat.standZ)) {
    p.x = seat.standX;
    p.z = seat.standZ;
  }
  send(hub, "seat", { userId, seatId: null, x: p.x, z: p.z, ry: p.ry });
  return { seatId: null };
}

export function emote(roomId: string, userId: string) {
  const hub = hubs.get(roomId);
  if (!hub?.players.has(userId)) throw Object.assign(new Error("ابتدا به اتاق متصل شوید."), { status: 409 });
  broadcast(roomId, "emote", { userId, kind: "wave" });
}

export function timer(roomId: string) {
  const s = state();
  const room = s.rooms.find((r) => r.id === roomId);
  if (!room) return;
  broadcast(roomId, "timer", { timer: room.timer, serverNow: Date.now() });
}

export function kick(roomId: string, userId: string, reason: string) {
  const hub = hubs.get(roomId);
  if (!hub) return;
  const p = hub.players.get(userId);
  if (!p) return;
  if (!p.bot) send(hub, "kicked", { reason });
  hub.players.delete(userId);
  send(hub, "leave", { userId });
  stopLoopIfEmpty(hub);
}

export function updateAvatar(userId: string, avatar: AvatarConfig) {
  for (const hub of hubs.values()) {
    const p = hub.players.get(userId);
    if (p) {
      p.avatar = avatar;
      send(hub, "avatar", { userId, avatar });
    }
  }
}

export function updateRole(roomId: string, userId: string, role: string) {
  const hub = hubs.get(roomId);
  const p = hub?.players.get(userId);
  if (hub && p) {
    p.role = role;
    send(hub, "role", { userId, role });
  }
}

export function updateBlockedFor(roomId: string, userId: string, blocked: string[]) {
  if (!hubs.has(roomId)) return;
  const hub = hubs.get(roomId)!;
  if (!hub.players.has(userId)) return;
  send(hub, "blocked", { blocked });
}

/** Seed a friendly opening line for rooms that have no chat yet. */
export function greet(roomId: string, name: string) {
  const hub = hubs.get(roomId);
  if (!hub) return;
  const bots = [...hub.players.values()].filter((p) => p.bot);
  if (!bots.length) return;
  const bot = bots[0];
  chat(roomId, bot.userId, bot.name, `سلام ${name}! خوش آمدی 🌿`);
}
