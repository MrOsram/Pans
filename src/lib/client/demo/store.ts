/**
 * Local (in-browser) data store for the static / GitHub-Pages build.
 *
 * The production app keeps all state in PostgreSQL behind `/api`. GitHub Pages can
 * only serve static files, so this module reproduces the same data model in
 * `localStorage` with a seeded demo dataset. Every API shape matches the server
 * modules in `src/lib/server/modules/*` so the UI works unchanged.
 */
import {
  ACHIEVEMENTS,
  DEFAULT_AVATAR,
  DEFAULT_PREFS,
  FREE_ITEM_KEYS,
  levelFromXp,
  xpForLevel,
  type AvatarConfig,
  type CatalogItem,
  type UserPrefs,
} from "@/lib/shared/catalog";
import type { EnvId } from "@/lib/shared/world";

export const STORE_KEY = "lalamoz.demo.v1";
/** bump to re-seed every visitor when the demo dataset changes */
const VERSION = 2;

export interface Profile {
  bio: string;
  isPrivate: boolean;
  showOnline: boolean;
  allowFriendRequests: boolean;
}

export interface User {
  id: string;
  username: string;
  displayName: string;
  password: string;
  role: "admin" | "user";
  xp: number;
  coins: number;
  streak: number;
  bestStreak: number;
  lastStreakDay: string | null;
  createdAt: string;
  profile: Profile;
  avatar: AvatarConfig;
  prefs: UserPrefs;
  lastSeenAt: string;
  isDemoPersona?: boolean;
}

export interface Friendship { id: string; requesterId: string; addresseeId: string; status: "pending" | "accepted"; createdAt: string }
export interface Block { blockerId: string; blockedId: string }
export interface Report { id: string; reporterId: string; targetUserId: string; roomId: string | null; reason: string; status: "open" | "resolved"; resolution: string | null; createdAt: string }
export interface Notification { id: string; userId: string; kind: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }
export interface Transaction { id: string; userId: string; kind: string; refId: string; coins: number; xp: number; note: string; createdAt: string }
export interface Achievement { userId: string; key: string; unlockedAt: string }
export interface AudioPreset { id: string; userId: string; name: string; mix: UserPrefs["lastMix"] }
export interface Subject { id: string; userId: string; name: string; color: string; archived: boolean; createdAt: string }
export interface Topic { id: string; userId: string; subjectId: string; name: string; difficult: boolean; needsReview: boolean; understanding: number; createdAt: string }
export interface Task { id: string; userId: string; title: string; done: boolean; subjectId: string | null; topicId: string | null; createdAt: string }
export interface Goal { id: string; userId: string; title: string; kind: "daily" | "weekly" | "long_term"; metric: "focus_minutes" | "sessions" | "reviews" | "manual"; target: number; subjectId: string | null; startsAt: string; endsAt: string; completedAt: string | null; createdAt: string }
export interface PlanItem { id: string; userId: string; weekday: number; subjectId: string | null; minutes: number; note: string }
export interface Note { id: string; userId: string; title: string; body: string; kind: "note" | "explanation"; subjectId: string | null; topicId: string | null; createdAt: string; updatedAt: string }
export interface Card { id: string; userId: string; front: string; back: string; subjectId: string | null; topicId: string | null; difficult: boolean; ease: number; intervalDays: number; reps: number; lapses: number; dueAt: string; createdAt: string }
export interface Review { id: string; userId: string; cardId: string; rating: number; selfExplanation: string | null; intervalAfterDays: number; createdAt: string }
export interface Session {
  id: string; userId: string; kind: "focus" | "break"; mode: "pomodoro" | "stopwatch" | "countdown" | "custom";
  status: "running" | "paused" | "completed" | "stopped";
  plannedSeconds: number | null; intention: string;
  subjectId: string | null; topicId: string | null; taskId: string | null; roomId: string | null;
  startedAt: string; lastResumedAt: string | null; accumulatedMs: number; focusSeconds: number;
  endedAt: string | null; xpAwarded: number; coinsAwarded: number;
}
export interface Timer { status: "idle" | "running" | "paused"; durationSec: number; startedAtMs: number; elapsedBeforeMs: number }
export interface Room {
  id: string; name: string; ownerId: string; environment: EnvId; visibility: "public" | "private";
  maxMembers: number; code: string; isPersonal: boolean; closedAt: string | null; createdAt: string; timer: Timer;
}
export interface RoomMember { roomId: string; userId: string; role: "owner" | "moderator" | "member"; status: "active" | "banned"; mutedUntil: string | null; joinedAt: string }
export interface Message { id: string; roomId: string; userId: string; body: string; createdAt: string }
export interface Invitation { id: string; kind: "room" | "party"; targetId: string; fromUserId: string; toUserId: string; status: "pending" | "accepted" | "declined"; createdAt: string }
export interface Party { id: string; name: string; leaderId: string; roomId: string | null; createdAt: string }
export interface PartyMember { partyId: string; userId: string; joinedAt: string }

export interface DemoState {
  version: number;
  session: string | null;
  users: Record<string, User>;
  friendships: Friendship[];
  blocks: Block[];
  reports: Report[];
  notifications: Notification[];
  transactions: Transaction[];
  achievements: Achievement[];
  inventory: { userId: string; itemKey: string }[];
  audioPresets: AudioPreset[];
  subjects: Subject[];
  topics: Topic[];
  tasks: Task[];
  goals: Goal[];
  planItems: PlanItem[];
  notes: Note[];
  cards: Card[];
  reviews: Review[];
  sessions: Session[];
  rooms: Room[];
  roomMembers: RoomMember[];
  messages: Message[];
  invitations: Invitation[];
  parties: Party[];
  partyMembers: PartyMember[];
  focusPresets: { id: string; userId: string; name: string; mode: string; focusMinutes: number; breakMinutes: number; longBreakMinutes: number }[];
}

/* ───────────────────────── helpers ───────────────────────── */
let counter = 0;
export function uid(): string {
  const rnd = () => Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0");
  counter += 1;
  const tail = (Date.now().toString(16).slice(-8) + counter.toString(16)).slice(-12).padStart(12, "0");
  return `${Date.now().toString(16).slice(-8).padStart(8, "0")}-${rnd()}-4${rnd().slice(1)}-8${rnd().slice(1)}-${tail}`;
}
export const iso = (ms: number) => new Date(ms).toISOString();
export const DAY = 86_400_000;
export const localDayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const startOfLocalDay = (ms: number) => new Date(new Date(ms).setHours(0, 0, 0, 0)).getTime();
/** 0 = شنبه … 6 = جمعه (matching the UI's weekday plan) */
export const weekDayIndex = (ms: number) => (new Date(ms).getDay() + 1) % 7;
export const startOfLocalWeek = (ms: number) => {
  const day = startOfLocalDay(ms);
  return day - weekDayIndex(ms) * DAY;
};

export const publicUser = (u: User) => ({
  id: u.id, username: u.username, displayName: u.displayName, level: levelFromXp(u.xp),
});

export const levelInfo = (xp: number) => {
  const level = levelFromXp(xp);
  return { level, levelStartXp: xpForLevel(level), nextLevelXp: xpForLevel(level + 1) };
};

export const ownedKeys = (s: DemoState, userId: string) =>
  new Set([...FREE_ITEM_KEYS, ...s.inventory.filter((i) => i.userId === userId).map((i) => i.itemKey)]);

export const catalogView = (s: DemoState, u: User, catalog: CatalogItem[]) => {
  const owned = ownedKeys(s, u.id);
  const level = levelFromXp(u.xp);
  return { coins: u.coins, level, items: catalog.map((i) => ({ ...i, owned: owned.has(i.key), locked: level < i.unlockLevel })) };
};

export const unreadCount = (s: DemoState, userId: string) => s.notifications.filter((n) => n.userId === userId && !n.readAt).length;
export const dueCount = (s: DemoState, userId: string) => s.cards.filter((c) => c.userId === userId && new Date(c.dueAt).getTime() <= Date.now()).length;

export const achievementDefs = ACHIEVEMENTS;

/* ───────────────────────── seed ───────────────────────── */
const SEED_MS = Date.now();
const d = (daysAgo: number, hour = 19) => {
  const base = new Date(SEED_MS - daysAgo * DAY);
  base.setHours(hour, 0, 0, 0);
  return base.toISOString();
};

const person = (
  id: string, username: string, displayName: string, o: Partial<User> = {},
): User => ({
  id, username, displayName, password: "demo1234", role: "user", xp: 180, coins: 40,
  streak: 0, bestStreak: 0, lastStreakDay: null, createdAt: d(120),
  profile: { bio: "", isPrivate: false, showOnline: true, allowFriendRequests: true },
  avatar: { ...DEFAULT_AVATAR }, prefs: { ...DEFAULT_PREFS, srs: { ...DEFAULT_PREFS.srs }, pomodoro: { ...DEFAULT_PREFS.pomodoro }, lastMix: { ...DEFAULT_PREFS.lastMix } },
  lastSeenAt: iso(Date.now()), isDemoPersona: true, ...o,
});

export function seed(): DemoState {
  const now = Date.now();
  const me = person("a0000000-0000-4000-8000-000000000001", "demo", "مهمان نمایشی", {
    role: "admin", xp: 520, coins: 135, streak: 4, bestStreak: 9,
    lastStreakDay: localDayKey(now), createdAt: d(46),
    profile: { bio: "دانشجوی مهندسی؛ عاشق مطالعه در کتابخانه‌های ساکت.", isPrivate: false, showOnline: true, allowFriendRequests: true },
    isDemoPersona: false,
    lastSeenAt: iso(now),
  });
  const sara = person("a0000000-0000-4000-8000-000000000002", "sara", "سارا محمدی", { xp: 940, coins: 90, lastSeenAt: iso(now - 20_000) });
  const reza = person("a0000000-0000-4000-8000-000000000003", "reza", "رضا کریمی", { xp: 410, lastSeenAt: iso(now - 45_000) });
  const mina = person("a0000000-0000-4000-8000-000000000004", "mina", "مینا تهرانی", { xp: 1580, coins: 210, lastSeenAt: iso(now - 3 * 60_000) });
  const hamid = person("a0000000-0000-4000-8000-000000000005", "hamid", "حمید احمدی", { xp: 120, lastSeenAt: iso(now - 2 * DAY) });

  const users: Record<string, User> = {};
  for (const u of [me, sara, reza, mina, hamid]) users[u.id] = u;

  const subjects: Subject[] = [
    { id: "b0000000-0000-4000-8000-000000000001", userId: me.id, name: "ریاضی ۲", color: "#7CC7EE", archived: false, createdAt: d(40) },
    { id: "b0000000-0000-4000-8000-000000000002", userId: me.id, name: "زیست‌شناسی", color: "#8AC8AC", archived: false, createdAt: d(38) },
    { id: "b0000000-0000-4000-8000-000000000003", userId: me.id, name: "زبان انگلیسی", color: "#A99BE8", archived: false, createdAt: d(30) },
  ];
  const topics: Topic[] = [
    { id: "c0000000-0000-4000-8000-000000000001", userId: me.id, subjectId: subjects[0].id, name: "مشتق", difficult: true, needsReview: true, understanding: 3, createdAt: d(39) },
    { id: "c0000000-0000-4000-8000-000000000002", userId: me.id, subjectId: subjects[0].id, name: "انتگرال", difficult: false, needsReview: false, understanding: 4, createdAt: d(39) },
    { id: "c0000000-0000-4000-8000-000000000003", userId: me.id, subjectId: subjects[1].id, name: "ژنتیک", difficult: false, needsReview: true, understanding: 2, createdAt: d(35) },
    { id: "c0000000-0000-4000-8000-000000000004", userId: me.id, subjectId: subjects[2].id, name: "واژگان سطح B2", difficult: false, needsReview: false, understanding: 4, createdAt: d(28) },
  ];

  const tasks: Task[] = [
    { id: "d0000000-0000-4000-8000-000000000001", userId: me.id, title: "حل تمرین‌های فصل ۴ ریاضی", done: false, subjectId: subjects[0].id, topicId: topics[0].id, createdAt: d(2, 9) },
    { id: "d0000000-0000-4000-8000-000000000002", userId: me.id, title: "خلاصه‌نویسی ژنتیک مندلی", done: false, subjectId: subjects[1].id, topicId: topics[2].id, createdAt: d(1, 20) },
    { id: "d0000000-0000-4000-8000-000000000003", userId: me.id, title: "۲۰ واژه جدید انگلیسی", done: true, subjectId: subjects[2].id, topicId: topics[3].id, createdAt: d(3, 18) },
  ];

  const goals: Goal[] = [
    { id: "e0000000-0000-4000-8000-000000000001", userId: me.id, title: "۶۰ دقیقه تمرکز امروز", kind: "daily", metric: "focus_minutes", target: 60, subjectId: null, startsAt: iso(startOfLocalDay(now)), endsAt: iso(startOfLocalDay(now) + DAY), completedAt: null, createdAt: d(1) },
    { id: "e0000000-0000-4000-8000-000000000002", userId: me.id, title: "۲۰ مرور فلش‌کارت این هفته", kind: "weekly", metric: "reviews", target: 20, subjectId: null, startsAt: iso(startOfLocalWeek(now)), endsAt: iso(startOfLocalWeek(now) + 7 * DAY), completedAt: null, createdAt: d(4) },
    { id: "e0000000-0000-4000-8000-000000000003", userId: me.id, title: "خلاصه‌نویسی فصل ۳ زیست", kind: "long_term", metric: "manual", target: 1, subjectId: subjects[1].id, startsAt: d(10), endsAt: d(-20), completedAt: d(6), createdAt: d(10) },
  ];

  const planItems: PlanItem[] = [
    { id: "f0000000-0000-4000-8000-000000000001", userId: me.id, weekday: weekDayIndex(now), subjectId: subjects[0].id, minutes: 60, note: "تمرین مشتق" },
    { id: "f0000000-0000-4000-8000-000000000002", userId: me.id, weekday: weekDayIndex(now), subjectId: subjects[2].id, minutes: 30, note: "واژگان" },
    { id: "f0000000-0000-4000-8000-000000000003", userId: me.id, weekday: (weekDayIndex(now) + 1) % 7, subjectId: subjects[1].id, minutes: 45, note: "ژنتیک" },
    { id: "f0000000-0000-4000-8000-000000000004", userId: me.id, weekday: (weekDayIndex(now) + 2) % 7, subjectId: subjects[0].id, minutes: 90, note: "انتگرال" },
  ];

  const notes: Note[] = [
    { id: "10000000-0000-4000-8000-000000000001", userId: me.id, title: "قاعده زنجیره‌ای در مشتق", body: "مشتق تابع مرکب: (f∘g)′ = f′(g(x))·g′(x).\nمثال: مشتق sin(3x) برابر 3cos(3x) است.", kind: "note", subjectId: subjects[0].id, topicId: topics[0].id, createdAt: d(8), updatedAt: d(4) },
    { id: "10000000-0000-4000-8000-000000000002", userId: me.id, title: "توضیح خودم از ژنوتیپ و فنوتیپ", body: "ژنوتیپ ترکیب ژن‌هاست و فنوتیپ صفت مشاهده‌پذیر.", kind: "explanation", subjectId: subjects[1].id, topicId: topics[2].id, createdAt: d(6), updatedAt: d(6) },
  ];

  const cards: Card[] = [
    { id: "20000000-0000-4000-8000-000000000001", userId: me.id, front: "مشتق sin(x) چیست؟", back: "cos(x)", subjectId: subjects[0].id, topicId: topics[0].id, difficult: false, ease: 2.5, intervalDays: 3, reps: 2, lapses: 0, dueAt: iso(now - 3600_000), createdAt: d(12) },
    { id: "20000000-0000-4000-8000-000000000002", userId: me.id, front: "قاعده ضرب در مشتق", back: "(fg)′ = f′g + fg′", subjectId: subjects[0].id, topicId: topics[0].id, difficult: true, ease: 2.2, intervalDays: 2, reps: 3, lapses: 1, dueAt: iso(now - 7200_000), createdAt: d(12) },
    { id: "20000000-0000-4000-8000-000000000003", userId: me.id, front: "واحد اندازه‌گیری انرژی در سلول", back: "ATP", subjectId: subjects[1].id, topicId: topics[2].id, difficult: false, ease: 2.6, intervalDays: 5, reps: 4, lapses: 0, dueAt: iso(now - 1800_000), createdAt: d(20) },
    { id: "20000000-0000-4000-8000-000000000004", userId: me.id, front: "الل مغلوب یعنی چه؟", back: "اللی که اثرش تنها در نبود الل غالب دیده می‌شود.", subjectId: subjects[1].id, topicId: topics[2].id, difficult: false, ease: 2.4, intervalDays: 4, reps: 2, lapses: 0, dueAt: iso(now - 900_000), createdAt: d(20) },
    { id: "20000000-0000-4000-8000-000000000005", userId: me.id, front: "to undertake", back: "به عهده گرفتن، متقبل شدن", subjectId: subjects[2].id, topicId: topics[3].id, difficult: false, ease: 2.5, intervalDays: 6, reps: 3, lapses: 0, dueAt: iso(now - 60_000), createdAt: d(15) },
    { id: "20000000-0000-4000-8000-000000000006", userId: me.id, front: "مشتق e^(2x)", back: "2e^(2x)", subjectId: subjects[0].id, topicId: topics[0].id, difficult: false, ease: 2.3, intervalDays: 1, reps: 1, lapses: 0, dueAt: iso(now + 2 * DAY), createdAt: d(5) },
    { id: "20000000-0000-4000-8000-000000000007", userId: me.id, front: "میتوکندری چه نقشی دارد؟", back: "تولید انرژی (ATP) از طریق تنفس سلولی", subjectId: subjects[1].id, topicId: topics[2].id, difficult: false, ease: 2.7, intervalDays: 21, reps: 6, lapses: 0, dueAt: iso(now + 9 * DAY), createdAt: d(45) },
    { id: "20000000-0000-4000-8000-000000000008", userId: me.id, front: "reluctant", back: "بی‌میل، کراهت‌دار", subjectId: subjects[2].id, topicId: topics[3].id, difficult: false, ease: 2.5, intervalDays: 30, reps: 7, lapses: 1, dueAt: iso(now + 12 * DAY), createdAt: d(50) },
  ];

  const sessions: Session[] = [];
  const reviews: Review[] = [];
  const transactions: Transaction[] = [];
  const subjectsList = subjects.map((x) => x.id);
  for (let i = 24; i >= 0; i--) {
    const count = i === 0 ? 2 : i % 4 === 0 ? 0 : i % 3 === 0 ? 2 : 1;
    for (let k = 0; k < count; k++) {
      const minutes = [15, 20, 25, 30, 45, 50, 60, 75][(i + k) % 8];
      const seconds = minutes * 60;
      const subjectId = subjectsList[(i + k) % subjectsList.length];
      const topicId = topics.find((t) => t.subjectId === subjectId)?.id ?? null;
      // today's sessions land a little earlier so the dashboard is never empty
      const startMs = i === 0
        ? Math.max(startOfLocalDay(SEED_MS) + 60_000, SEED_MS - (k + 1) * 50 * 60_000)
        : SEED_MS - i * DAY - (k + 1) * 3 * 3600_000;
      sessions.push({
        id: uid(), userId: me.id, kind: "focus", mode: k % 2 === 0 ? "pomodoro" : "countdown",
        status: minutes >= 45 ? "completed" : k === 1 ? "stopped" : "completed",
        plannedSeconds: minutes >= 60 ? null : seconds, intention: k === 0 ? "تمرین ریاضی" : "",
        subjectId, topicId, taskId: null, roomId: null,
        startedAt: iso(startMs), lastResumedAt: null, accumulatedMs: seconds * 1000,
        focusSeconds: seconds, endedAt: iso(startMs + seconds * 1000), xpAwarded: minutes, coinsAwarded: Math.floor(minutes / 5),
      });
      transactions.push({ id: uid(), userId: me.id, kind: "focus", refId: `seed-${i}-${k}`, coins: Math.floor(minutes / 5), xp: minutes, note: "جلسه تمرکز", createdAt: iso(startMs + seconds * 1000) });
    }
  }
  for (let i = 13; i >= 0; i--) {
    const n = [4, 0, 7, 2, 5, 9, 3, 6, 0, 8, 4, 2, 5, 7][13 - i];
    for (let k = 0; k < n; k++) {
      const at = SEED_MS - i * DAY + (k + 1) * 40 * 60_000;
      reviews.push({ id: uid(), userId: me.id, cardId: cards[k % cards.length].id, rating: [1, 2, 3, 3, 4, 4][k % 6], selfExplanation: null, intervalAfterDays: 2, createdAt: iso(at) });
    }
  }
  transactions.push(
    { id: uid(), userId: me.id, kind: "purchase", refId: "accessory:glasses", coins: -50, xp: 0, note: "عینک مطالعه", createdAt: d(9, 21) },
    { id: uid(), userId: me.id, kind: "achievement", refId: "streak_3", coins: 15, xp: 30, note: "سه روز پیوسته", createdAt: d(7, 22) },
    { id: uid(), userId: me.id, kind: "goal", refId: "seed-goal", coins: 25, xp: 40, note: "تکمیل هدف", createdAt: d(6, 22) },
    { id: uid(), userId: me.id, kind: "review", refId: "seed-review", coins: 0, xp: 1, note: "مرور فلش‌کارت", createdAt: d(1, 20) },
  );

  const rooms: Room[] = [
    { id: "30000000-0000-4000-8000-000000000001", name: "کتابخانه عصرگاهی", ownerId: sara.id, environment: "grand_library", visibility: "public", maxMembers: 24, code: "LIB724", isPersonal: false, closedAt: null, createdAt: d(3, 16), timer: { status: "idle", durationSec: 1500, startedAtMs: 0, elapsedBeforeMs: 0 } },
    { id: "30000000-0000-4000-8000-000000000002", name: "شب بارانی", ownerId: mina.id, environment: "rainy_room", visibility: "public", maxMembers: 8, code: "RAIN99", isPersonal: false, closedAt: null, createdAt: d(2, 20), timer: { status: "idle", durationSec: 1500, startedAtMs: 0, elapsedBeforeMs: 0 } },
    { id: "30000000-0000-4000-8000-000000000003", name: "سالن مطالعه گروهی", ownerId: reza.id, environment: "group_hall", visibility: "public", maxMembers: 24, code: "HALL24", isPersonal: false, closedAt: null, createdAt: d(1, 18), timer: { status: "idle", durationSec: 1500, startedAtMs: 0, elapsedBeforeMs: 0 } },
    { id: "30000000-0000-4000-8000-000000000004", name: "اتاق خصوصی من", ownerId: me.id, environment: "sanctuary", visibility: "private", maxMembers: 4, code: "MYROOM", isPersonal: false, closedAt: null, createdAt: d(5, 12), timer: { status: "idle", durationSec: 1500, startedAtMs: 0, elapsedBeforeMs: 0 } },
  ];
  const roomMembers: RoomMember[] = [
    { roomId: rooms[0].id, userId: sara.id, role: "owner", status: "active", mutedUntil: null, joinedAt: d(3, 16) },
    { roomId: rooms[0].id, userId: mina.id, role: "member", status: "active", mutedUntil: null, joinedAt: d(3, 17) },
    { roomId: rooms[1].id, userId: mina.id, role: "owner", status: "active", mutedUntil: null, joinedAt: d(2, 20) },
    { roomId: rooms[2].id, userId: reza.id, role: "owner", status: "active", mutedUntil: null, joinedAt: d(1, 18) },
    { roomId: rooms[2].id, userId: sara.id, role: "moderator", status: "active", mutedUntil: null, joinedAt: d(1, 19) },
    { roomId: rooms[3].id, userId: me.id, role: "owner", status: "active", mutedUntil: null, joinedAt: d(5, 12) },
  ];
  const messages: Message[] = [
    { id: uid(), roomId: rooms[0].id, userId: sara.id, body: "سلام! امروز روی چیه کار می‌کنید؟", createdAt: iso(now - 50 * 60_000) },
    { id: uid(), roomId: rooms[0].id, userId: mina.id, body: "من ژنتیک می‌خوانم 🌱", createdAt: iso(now - 45 * 60_000) },
    { id: uid(), roomId: rooms[1].id, userId: mina.id, body: "صدای باران را روی «باران» گذاشتم؛ خیلی کمک می‌کند.", createdAt: iso(now - 30 * 60_000) },
    { id: uid(), roomId: rooms[2].id, userId: reza.id, body: "تایمر ۲۵ دقیقه‌ای را شروع کنیم؟", createdAt: iso(now - 20 * 60_000) },
  ];

  return {
    version: VERSION,
    session: me.id,
    users,
    friendships: [
      { id: "40000000-0000-4000-8000-000000000001", requesterId: me.id, addresseeId: sara.id, status: "accepted", createdAt: d(30) },
      { id: "40000000-0000-4000-8000-000000000002", requesterId: reza.id, addresseeId: me.id, status: "accepted", createdAt: d(25) },
      { id: "40000000-0000-4000-8000-000000000003", requesterId: me.id, addresseeId: mina.id, status: "accepted", createdAt: d(20) },
      { id: "40000000-0000-4000-8000-000000000004", requesterId: hamid.id, addresseeId: me.id, status: "pending", createdAt: d(1, 21) },
    ],
    blocks: [],
    reports: [
      { id: "50000000-0000-4000-8000-000000000001", reporterId: sara.id, targetUserId: hamid.id, roomId: null, reason: "پیام تبلیغاتی در چت اتاق", status: "open", resolution: null, createdAt: d(2, 22) },
    ],
    notifications: [
      { id: uid(), userId: me.id, kind: "friend", title: "حمید احمدی درخواست دوستی فرستاد", body: "@hamid", link: "/friends", readAt: null, createdAt: d(1, 21) },
      { id: uid(), userId: me.id, kind: "achievement", title: "دستاورد: سه روز پیوسته", body: "+15 سکه", link: "/achievements", readAt: d(6, 22), createdAt: d(7, 22) },
      { id: uid(), userId: me.id, kind: "goal", title: "هدف کامل شد 🎯", body: "+40 امتیاز و +25 سکه", link: "/learn", readAt: null, createdAt: d(6, 22) },
    ],
    transactions,
    achievements: [
      { userId: me.id, key: "first_session", unlockedAt: d(40) },
      { userId: me.id, key: "sessions_10", unlockedAt: d(20) },
      { userId: me.id, key: "streak_3", unlockedAt: d(7) },
      { userId: me.id, key: "goal_first", unlockedAt: d(6) },
    ],
    inventory: [{ userId: me.id, itemKey: "accessory:glasses" }],
    audioPresets: [
      { id: "60000000-0000-4000-8000-000000000001", userId: me.id, name: "باران آرام", mix: { ambience: "rain", ambienceVolume: 0.45, music: "instrumental", musicVolume: 0.25 } },
    ],
    subjects, topics, tasks, goals, planItems, notes, cards, reviews, sessions,
    rooms, roomMembers, messages,
    invitations: [],
    parties: [{ id: "70000000-0000-4000-8000-000000000001", name: "گروه مطالعه شب", leaderId: me.id, roomId: null, createdAt: d(8) }],
    partyMembers: [
      { partyId: "70000000-0000-4000-8000-000000000001", userId: me.id, joinedAt: d(8) },
      { partyId: "70000000-0000-4000-8000-000000000001", userId: sara.id, joinedAt: d(8) },
    ],
    focusPresets: [
      { id: "80000000-0000-4000-8000-000000000001", userId: me.id, name: "پومودورو کلاسیک", mode: "pomodoro", focusMinutes: 25, breakMinutes: 5, longBreakMinutes: 15 },
      { id: "80000000-0000-4000-8000-000000000002", userId: me.id, name: "مطالعه عمیق ۵۰", mode: "countdown", focusMinutes: 50, breakMinutes: 10, longBreakMinutes: 20 },
    ],
  };
}

/* ───────────────────────── persistence ───────────────────────── */
let cache: DemoState | null = null;
const isBrowser = typeof window !== "undefined";

export function state(): DemoState {
  if (cache) return cache;
  if (isBrowser) {
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoState;
        if (parsed?.version === VERSION) {
          cache = parsed;
          return cache;
        }
      }
    } catch {
      /* corrupted storage → reseed */
    }
  }
  cache = seed();
  save();
  return cache;
}

export function save(): void {
  if (!cache || !isBrowser) return;
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(cache));
  } catch {
    /* quota / private mode — the in-memory cache still works */
  }
}

export function reset(): void {
  cache = seed();
  save();
}

export function currentUser(): User | null {
  const s = state();
  return s.session ? s.users[s.session] ?? null : null;
}

export function requireUser(): User {
  const u = currentUser();
  if (!u) {
    const err = new Error("برای ادامه وارد حساب خود شوید.");
    (err as Error & { status?: number }).status = 401;
    throw err;
  }
  return u;
}
