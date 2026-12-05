/**
 * In-browser implementation of the whole `/api` surface used by the UI.
 *
 * This is the static-hosting counterpart of `src/lib/server/router.ts` +
 * `src/lib/server/modules/*`. Response shapes intentionally match the server
 * modules so components stay untouched. Rewards, streaks, SRS scheduling and
 * stats use the same shared rules from `@/lib/shared/catalog`.
 */
import {
  ACHIEVEMENTS,
  CATALOG,
  DEFAULT_AVATAR,
  DEFAULT_PREFS,
  REWARD_RULES,
  itemKeysOf,
  levelFromXp,
  type AvatarConfig,
  type UserPrefs,
} from "@/lib/shared/catalog";
import { ENV_IDS, ENV_META, isEnvId, type EnvId } from "@/lib/shared/world";
import * as rt from "./realtime";
import {
  DAY,
  dueCount,
  iso,
  levelInfo,
  localDayKey,
  startOfLocalDay,
  startOfLocalWeek,
  save,
  state,
  uid,
  unreadCount,
  weekDayIndex,
  type Card,
  type Goal,
  type Room,
  type Session,
  type User,
} from "./store";

export class DemoError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "DemoError";
  }
}
const fail = (status: number, message: string): never => {
  throw new DemoError(status, message);
};

const s = () => state();
const now = () => Date.now();

function me(): User {
  const u = s().session ? s().users[s().session!] : null;
  if (!u) throw new DemoError(401, "برای ادامه وارد حساب خود شوید.");
  u.lastSeenAt = iso(now());
  return u;
}

function notify(userId: string, kind: string, title: string, body = "", link: string | null = null) {
  s().notifications.unshift({
    id: uid(), userId, kind, title: title.slice(0, 120), body: body.slice(0, 300), link, readAt: null, createdAt: iso(now()),
  });
}

function grant(user: User, kind: string, refId: string, coins: number, xp: number, note = "") {
  const st = s();
  if (!coins && !xp) return false;
  if (st.transactions.some((t) => t.userId === user.id && t.kind === kind && t.refId === refId)) return false;
  st.transactions.push({ id: uid(), userId: user.id, kind, refId, coins, xp, note, createdAt: iso(now()) });
  user.coins = Math.max(0, user.coins + coins);
  user.xp = Math.max(0, user.xp + xp);
  return true;
}

function todayTotals(userId: string, kind: string) {
  const since = startOfLocalDay(now());
  let xp = 0;
  let coins = 0;
  for (const t of s().transactions) {
    if (t.userId !== userId || t.kind !== kind) continue;
    if (new Date(t.createdAt).getTime() < since) continue;
    xp += t.xp;
    coins += t.coins;
  }
  return { xp, coins };
}

function levelCheck(user: User, beforeXp: number) {
  const lv = levelFromXp(user.xp);
  if (lv > levelFromXp(beforeXp)) {
    notify(user.id, "level", `به سطح ${lv} رسیدید`, "گزینه‌ها و محیط‌های جدیدی ممکن است باز شده باشند.", "/inventory");
  }
}

function updateStreak(user: User) {
  const today = localDayKey(now());
  if (user.lastStreakDay === today) return;
  const since = startOfLocalDay(now());
  const seconds = s()
    .sessions.filter((x) => x.userId === user.id && x.kind === "focus" && x.endedAt && new Date(x.endedAt).getTime() >= since)
    .reduce((a, x) => a + x.focusSeconds, 0);
  if (seconds < REWARD_RULES.streakMinSeconds) return;
  const yesterday = localDayKey(now() - DAY);
  const streak = user.lastStreakDay === yesterday ? user.streak + 1 : 1;
  user.streak = streak;
  user.bestStreak = Math.max(user.bestStreak, streak);
  user.lastStreakDay = today;
}

function checkAchievements(user: User) {
  const st = s();
  const sessions = st.sessions.filter((x) => x.userId === user.id && x.kind === "focus" && x.focusSeconds >= REWARD_RULES.minRewardSeconds);
  const focusSec = sessions.reduce((a, x) => a + x.focusSeconds, 0);
  const reviews = st.reviews.filter((r) => r.userId === user.id).length;
  const goalsDone = st.goals.filter((g) => g.userId === user.id && g.completedAt).length;
  const friends = st.friendships.filter((f) => f.status === "accepted" && (f.requesterId === user.id || f.addresseeId === user.id)).length;
  const group = sessions.filter((x) => x.roomId).length;
  const checks: Record<string, boolean> = {
    first_session: sessions.length >= 1,
    sessions_10: sessions.length >= 10,
    sessions_50: sessions.length >= 50,
    focus_10h: focusSec >= 36_000,
    focus_50h: focusSec >= 180_000,
    streak_3: user.bestStreak >= 3,
    streak_7: user.bestStreak >= 7,
    streak_30: user.bestStreak >= 30,
    reviews_50: reviews >= 50,
    reviews_500: reviews >= 500,
    goal_first: goalsDone >= 1,
    friend_first: friends >= 1,
    level_5: levelFromXp(user.xp) >= 5,
    group_session: group >= 1,
  };
  for (const def of ACHIEVEMENTS) {
    if (!checks[def.key]) continue;
    if (st.achievements.some((a) => a.userId === user.id && a.key === def.key)) continue;
    st.achievements.push({ userId: user.id, key: def.key, unlockedAt: iso(now()) });
    grant(user, "achievement", def.key, def.coins, def.xp, def.title);
    notify(user.id, "achievement", `دستاورد: ${def.title}`, `+${def.coins} سکه`, "/achievements");
  }
}

function rewardFocusSession(user: User, sessionId: string, seconds: number) {
  const R = REWARD_RULES;
  if (seconds < R.minRewardSeconds) return { xp: 0, coins: 0, reason: "جلسه‌های کوتاه‌تر از ۵ دقیقه پاداش ندارند." };
  const before = user.xp;
  const credited = Math.min(seconds, R.maxRewardSecondsPerSession);
  const minutes = Math.floor(credited / 60);
  const today = todayTotals(user.id, "focus");
  const xp = Math.max(0, Math.min(minutes * R.xpPerMinute, R.dailyFocusXpCap - today.xp));
  const coins = Math.max(0, Math.min(Math.floor(minutes / 5) * R.coinsPerFiveMinutes, R.dailyFocusCoinCap - today.coins));
  let reason: string | null = null;
  if (!xp && !coins) reason = "سقف پاداش روزانه تکمیل شده است.";
  else if (xp < minutes * R.xpPerMinute) reason = "بخشی از پاداش به‌دلیل سقف روزانه اعمال نشد.";
  grant(user, "focus", sessionId, coins, xp, "جلسه تمرکز");
  updateStreak(user);
  levelCheck(user, before);
  checkAchievements(user);
  return { xp, coins, reason };
}

function rewardReview(user: User, reviewId: string) {
  const today = todayTotals(user.id, "review");
  const xp = Math.min(REWARD_RULES.reviewXp, REWARD_RULES.dailyReviewXpCap - today.xp);
  if (xp <= 0) return 0;
  const before = user.xp;
  grant(user, "review", reviewId, 0, xp, "مرور فلش‌کارت");
  levelCheck(user, before);
  return xp;
}

function rewardGoal(user: User, goalId: string) {
  const before = user.xp;
  const ok = grant(user, "goal", goalId, REWARD_RULES.goalCoins, REWARD_RULES.goalXp, "تکمیل هدف");
  if (ok) {
    notify(user.id, "goal", "هدف کامل شد 🎯", `+${REWARD_RULES.goalXp} امتیاز و +${REWARD_RULES.goalCoins} سکه`, "/learn");
    levelCheck(user, before);
    checkAchievements(user);
  }
  return ok;
}

/* ───────────────────────── goals / SRS ───────────────────────── */

function goalProgress(user: User, g: Goal): number {
  if (g.metric === "manual") return g.completedAt ? g.target : 0;
  const from = new Date(g.startsAt).getTime();
  const to = new Date(g.endsAt).getTime();
  if (g.metric === "reviews") {
    return s().reviews.filter((r) => r.userId === user.id && new Date(r.createdAt).getTime() >= from && new Date(r.createdAt).getTime() < to).length;
  }
  const sessions = s().sessions.filter((x) =>
    x.userId === user.id && x.kind === "focus" && x.endedAt &&
    new Date(x.endedAt).getTime() >= from && new Date(x.endedAt).getTime() < to &&
    (!g.subjectId || x.subjectId === g.subjectId));
  if (g.metric === "sessions") return sessions.filter((x) => x.focusSeconds >= REWARD_RULES.minRewardSeconds).length;
  return Math.floor(sessions.reduce((a, x) => a + x.focusSeconds, 0) / 60);
}

function evaluateGoals(user: User) {
  for (const g of s().goals) {
    if (g.userId !== user.id || g.completedAt || g.metric === "manual") continue;
    if (new Date(g.startsAt).getTime() > now()) continue;
    if (goalProgress(user, g) >= g.target) {
      g.completedAt = iso(now());
      rewardGoal(user, g.id);
    }
  }
}

function schedule(card: Pick<Card, "ease" | "intervalDays" | "reps" | "lapses">, rating: number, cfg: UserPrefs["srs"]) {
  let { ease, intervalDays, reps, lapses } = card;
  if (rating === 1) {
    lapses += 1;
    reps = 0;
    intervalDays = 0;
    ease = Math.max(1.3, ease - 0.2);
  } else {
    if (rating === 2) {
      intervalDays = reps === 0 ? cfg.firstIntervals[0] * 0.5 : Math.max(1, intervalDays * cfg.hardFactor);
      ease = Math.max(1.3, ease - 0.15);
    } else if (rating === 3) {
      intervalDays = reps === 0 ? cfg.firstIntervals[0] : reps === 1 ? cfg.firstIntervals[1] : intervalDays * ease;
    } else {
      intervalDays = reps === 0 ? cfg.firstIntervals[1] : Math.max(cfg.firstIntervals[1], intervalDays * ease * cfg.easyBonus);
      ease += 0.15;
    }
    reps += 1;
  }
  intervalDays = Math.min(cfg.maxIntervalDays, intervalDays);
  const dueMs = rating === 1 ? 10 * 60_000 : intervalDays * DAY;
  return { ease, intervalDays, reps, lapses, dueAt: iso(now() + dueMs) };
}

/* ───────────────────────── focus sessions ───────────────────────── */

const measuredMs = (x: Session, at = now()) =>
  x.accumulatedMs + (x.status === "running" && x.lastResumedAt ? Math.max(0, at - new Date(x.lastResumedAt).getTime()) : 0);

const sessionView = (x: Session) => ({
  id: x.id, kind: x.kind, mode: x.mode, status: x.status, plannedSeconds: x.plannedSeconds, intention: x.intention,
  subjectId: x.subjectId, topicId: x.topicId, taskId: x.taskId, roomId: x.roomId, startedAt: x.startedAt,
  elapsedMs: measuredMs(x), serverNow: now(), focusSeconds: x.focusSeconds,
  xpAwarded: x.xpAwarded, coinsAwarded: x.coinsAwarded, endedAt: x.endedAt,
});

const activeSession = (userId: string) =>
  s().sessions.find((x) => x.userId === userId && (x.status === "running" || x.status === "paused")) ?? null;

/* ───────────────────────── rooms ───────────────────────── */

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const makeCode = () => Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join("");

const roomView = (r: Room, online: number, owner?: string) => ({
  id: r.id, name: r.name, environment: r.environment, visibility: r.visibility, maxMembers: r.maxMembers,
  online, ownerId: r.ownerId, owner, code: r.code, isPersonal: r.isPersonal, createdAt: r.createdAt,
});

function roomById(id: string): Room {
  const r = s().rooms.find((x) => x.id === id);
  if (!r || r.closedAt) fail(404, "اتاق پیدا نشد یا بسته شده است.");
  return r!;
}

const memberOf = (roomId: string, userId: string) => s().roomMembers.find((m) => m.roomId === roomId && m.userId === userId) ?? null;
const isBlockedEitherWay = (a: string, b: string) => s().blocks.some((x) => (x.blockerId === a && x.blockedId === b) || (x.blockerId === b && x.blockedId === a));
const areFriends = (a: string, b: string) =>
  s().friendships.some((f) => f.status === "accepted" && ((f.requesterId === a && f.addresseeId === b) || (f.requesterId === b && f.addresseeId === a)));

function createRoomRow(user: User, o: { name: string; environment: string; visibility: "public" | "private"; maxMembers: number; personal?: boolean }): Room {
  if (!isEnvId(o.environment)) fail(400, "محیط نامعتبر است.");
  const env = o.environment as EnvId;
  const meta = ENV_META[env];
  if (levelFromXp(user.xp) < meta.unlockLevel) fail(403, `این محیط از سطح ${meta.unlockLevel} باز می‌شود.`);
  const st = s();
  const open = st.rooms.filter((r) => r.ownerId === user.id && !r.closedAt && !r.isPersonal).length;
  if (!o.personal && open >= 8) fail(400, "حداکثر ۸ اتاق باز می‌توانید داشته باشید.");
  const room: Room = {
    id: uid(),
    name: o.name,
    ownerId: user.id,
    environment: env,
    visibility: o.visibility,
    maxMembers: Math.min(o.maxMembers, meta.capacity),
    code: makeCode(),
    isPersonal: !!o.personal,
    closedAt: null,
    createdAt: iso(now()),
    timer: { status: "idle", durationSec: 1500, startedAtMs: 0, elapsedBeforeMs: 0 },
  };
  st.rooms.push(room);
  st.roomMembers.push({ roomId: room.id, userId: user.id, role: "owner", status: "active", mutedUntil: null, joinedAt: iso(now()) });
  return room;
}

function enterRoom(room: Room, user: User) {
  const m = memberOf(room.id, user.id);
  if (m?.status === "banned") fail(403, "شما از این اتاق مسدود شده‌اید.");
  if (s().blocks.some((b) => b.blockerId === room.ownerId && b.blockedId === user.id)) fail(403, "ورود به این اتاق برای شما ممکن نیست.");
  if (!m) {
    let allowed = room.visibility === "public";
    if (!allowed) {
      allowed = s().invitations.some((i) => i.kind === "room" && i.targetId === room.id && i.toUserId === user.id && i.status === "accepted");
    }
    if (!allowed) {
      allowed = s().partyMembers.some((pm) => pm.userId === user.id && s().parties.some((p) => p.id === pm.partyId && p.roomId === room.id));
    }
    if (!allowed) fail(403, "این اتاق خصوصی است؛ با کد دعوت وارد شوید.");
    s().roomMembers.push({ roomId: room.id, userId: user.id, role: "member", status: "active", mutedUntil: null, joinedAt: iso(now()) });
  }
  const online = rt.onlineCounts().get(room.id) ?? 0;
  const already = rt.currentRoomOf(user.id) === room.id;
  if (!already && online >= room.maxMembers) fail(409, "ظرفیت اتاق تکمیل است.");
}

function requireManager(roomId: string, userId: string, ownerOnly = false) {
  const m = memberOf(roomId, userId);
  if (!m || m.status !== "active" || (ownerOnly ? m.role !== "owner" : m.role === "member")) fail(403, "برای این کار دسترسی ندارید.");
  return m!;
}

/* ───────────────────────── stats ───────────────────────── */

function statsView(user: User) {
  const tzNow = now();
  const todayStart = startOfLocalDay(tzNow);
  const weekStart = startOfLocalWeek(tzNow);
  const monthKey = localDayKey(tzNow).slice(0, 7);
  const rows = s().sessions.filter((x) =>
    x.userId === user.id && x.kind === "focus" && (x.status === "completed" || x.status === "stopped") && x.endedAt &&
    new Date(x.endedAt).getTime() >= todayStart - 190 * DAY);
  const byDay = new Map<string, number>();
  let today = 0;
  let week = 0;
  let month = 0;
  for (const r of rows) {
    const t = new Date(r.endedAt!).getTime();
    const k = localDayKey(t);
    byDay.set(k, (byDay.get(k) ?? 0) + r.focusSeconds);
    if (t >= todayStart) today += r.focusSeconds;
    if (t >= weekStart) week += r.focusSeconds;
    if (k.startsWith(monthKey)) month += r.focusSeconds;
  }
  const daily = Array.from({ length: 30 }, (_, i) => {
    const k = localDayKey(todayStart - (29 - i) * DAY + 12 * 3600_000);
    return { date: k, minutes: Math.round((byDay.get(k) ?? 0) / 60) };
  });
  const weekly = Array.from({ length: 8 }, (_, i) => {
    const ws = weekStart - (7 - i) * 7 * DAY;
    const we = ws + 7 * DAY;
    const sec = rows.filter((r) => {
      const t = new Date(r.endedAt!).getTime();
      return t >= ws && t < we;
    }).reduce((a, r) => a + r.focusSeconds, 0);
    return { date: localDayKey(ws + DAY / 2), minutes: Math.round(sec / 60) };
  });
  const monthly = Array.from({ length: 6 }, (_, i) => {
    const dt = new Date(tzNow);
    dt.setDate(1);
    dt.setMonth(dt.getMonth() - (5 - i));
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
    const sec = rows.filter((r) => localDayKey(new Date(r.endedAt!).getTime()).startsWith(key)).reduce((a, r) => a + r.focusSeconds, 0);
    return { date: `${key}-01`, minutes: Math.round(sec / 60) };
  });
  const finished = rows.filter((r) => r.focusSeconds >= 60);
  const completed = rows.filter((r) => r.status === "completed").length;
  const avg = finished.length ? Math.round(finished.reduce((a, r) => a + r.focusSeconds, 0) / finished.length / 60) : 0;
  const activeDays = daily.slice(2).filter((x) => x.minutes * 60 >= REWARD_RULES.streakMinSeconds).length;

  const recent = rows.filter((r) => new Date(r.endedAt!).getTime() >= todayStart - 29 * DAY);
  const st = s();
  const subjectDist = new Map<string, number>();
  const topicDist = new Map<string, number>();
  for (const r of recent) {
    subjectDist.set(r.subjectId ?? "none", (subjectDist.get(r.subjectId ?? "none") ?? 0) + r.focusSeconds);
    if (r.topicId) topicDist.set(r.topicId, (topicDist.get(r.topicId) ?? 0) + r.focusSeconds);
  }
  const goalBase = st.goals.filter((g) => g.userId === user.id && new Date(g.createdAt).getTime() >= tzNow - 90 * DAY && (g.completedAt || new Date(g.endsAt).getTime() < tzNow));
  const goalDone = goalBase.filter((g) => g.completedAt).length;

  const recentReviews = st.reviews.filter((r) => r.userId === user.id && new Date(r.createdAt).getTime() >= todayStart - 13 * DAY);
  const reviewDaily = Array.from({ length: 14 }, (_, i) => {
    const k = localDayKey(todayStart - (13 - i) * DAY + 12 * 3600_000);
    return { date: k, count: recentReviews.filter((r) => localDayKey(new Date(r.createdAt).getTime()) === k).length };
  });
  const cards = st.cards.filter((c) => c.userId === user.id);
  const mature = cards.filter((c) => c.intervalDays >= 21).length;
  const fresh = cards.filter((c) => c.reps === 0).length;
  const due = cards.filter((c) => new Date(c.dueAt).getTime() <= tzNow).length;

  return {
    focus: { todaySeconds: today, weekSeconds: week, monthSeconds: month },
    daily, weekly, monthly,
    sessions: { completed, finished: finished.length, avgMinutes: avg },
    consistency: { activeDays, window: 28, ratio: activeDays / 28 },
    subjects: [...subjectDist].map(([id, sec]) => {
      const sub = st.subjects.find((x) => x.id === id);
      return { id, name: sub?.name ?? "بدون موضوع", color: sub?.color ?? "#5a6b86", minutes: Math.round(sec / 60) };
    }).sort((a, b) => b.minutes - a.minutes),
    topics: [...topicDist].map(([id, sec]) => {
      const t = st.topics.find((x) => x.id === id);
      return { id, name: t?.name ?? "—", minutes: Math.round(sec / 60) };
    }).sort((a, b) => b.minutes - a.minutes).slice(0, 8),
    goals: { completed: goalDone, total: goalBase.length, ratio: goalBase.length ? goalDone / goalBase.length : null },
    reviews: {
      daily: reviewDaily, last14: recentReviews.length,
      retention: recentReviews.length ? recentReviews.filter((r) => r.rating >= 3).length / recentReviews.length : null,
    },
    learning: { cards: cards.length, mature, fresh, due, ratio: cards.length ? mature / cards.length : null },
  };
}

/* ───────────────────────── social presence ───────────────────────── */

const personaOnline = (u: User) => !!u.isDemoPersona && !!u.profile.showOnline;

/** People currently in a room: live streams + scripted demo personas. */
function roomOnline(roomId: string) {
  const live = rt.onlineCounts().get(roomId) ?? 0;
  const personas = Object.values(s().users).filter((u) => personaOnline(u) &&
    s().roomMembers.some((m) => m.roomId === roomId && m.userId === u.id && m.status === "active")).length;
  return live + personas;
}

function presenceOf(u: User) {
  if (u.isDemoPersona && u.profile.showOnline) u.lastSeenAt = iso(now());
  const online = personaOnline(u) || (!!u.profile.showOnline && now() - new Date(u.lastSeenAt).getTime() < 70_000);
  let roomId: string | null = null;
  if (online) {
    roomId = rt.currentRoomOf(u.id);
    if (!roomId) {
      const m = s().roomMembers.find((x) => x.userId === u.id && x.status === "active" &&
        s().rooms.some((r) => r.id === x.roomId && !r.closedAt && r.visibility === "public"));
      roomId = m?.roomId ?? null;
    }
  }
  return { id: u.id, username: u.username, displayName: u.displayName, level: levelFromXp(u.xp), online, roomId };
}

/* ───────────────────────── router ───────────────────────── */
type Params = Record<string, string>;

export function demoRequest(rawPath: string, method: string, body: unknown): unknown {
  const [pathname, search = ""] = rawPath.split("?");
  const segs = pathname.split("/").filter(Boolean);
  const q = new URLSearchParams(search);
  const b = (body ?? {}) as Record<string, any>;
  const st = s();

  const route = (m: string, pattern: string): Params | null => {
    const parts = pattern.split("/").filter(Boolean);
    if (m !== method || parts.length !== segs.length) return null;
    const params: Params = {};
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].startsWith(":")) params[parts[i].slice(1)] = decodeURIComponent(segs[i]);
      else if (parts[i] !== segs[i]) return null;
    }
    return params;
  };
  const done = <T,>(value: T): T => {
    return value;
  };

  try {
    /* ── auth ── */
    let p: Params | null;
    if ((p = route("POST", "/auth/register"))) {
      const username = String(b.username ?? "").trim().toLowerCase();
      const password = String(b.password ?? "");
      const displayName = String(b.displayName ?? "").trim() || username;
      if (!/^[a-z0-9_]{3,24}$/.test(username)) fail(400, "نام کاربری باید ۳ تا ۲۴ نویسه و شامل حروف انگلیسی، عدد یا _ باشد.");
      if (password.length < 8) fail(400, "گذرواژه باید حداقل ۸ نویسه باشد.");
      if (Object.values(st.users).some((u) => u.username.toLowerCase() === username)) fail(409, "این نام کاربری قبلاً انتخاب شده است.");
      const id = uid();
      const user: User = {
        id, username, displayName: displayName.slice(0, 40), password, role: "user", xp: 0, coins: 0,
        streak: 0, bestStreak: 0, lastStreakDay: null, createdAt: iso(now()),
        profile: { bio: "", isPrivate: false, showOnline: true, allowFriendRequests: true },
        avatar: { ...DEFAULT_AVATAR },
        prefs: { ...DEFAULT_PREFS, srs: { ...DEFAULT_PREFS.srs }, pomodoro: { ...DEFAULT_PREFS.pomodoro }, lastMix: { ...DEFAULT_PREFS.lastMix } },
        lastSeenAt: iso(now()),
      };
      st.users[id] = user;
      st.session = id;
      return done({ ok: true });
    }

    if ((p = route("POST", "/auth/login"))) {
      const username = String(b.username ?? "").trim().toLowerCase();
      const user = Object.values(st.users).find((u) => u.username.toLowerCase() === username);
      if (!user || user.password !== String(b.password ?? "")) fail(401, "نام کاربری یا گذرواژه نادرست است.");
      st.session = user!.id;
      user!.lastSeenAt = iso(now());
      return done({ ok: true });
    }

    if ((p = route("POST", "/auth/logout"))) {
      st.session = null;
      return done({ ok: true });
    }

    if ((p = route("POST", "/auth/password"))) {
      const u = me();
      if (u.password !== String(b.current ?? "")) fail(403, "گذرواژه فعلی نادرست است.");
      const next = String(b.next ?? "");
      if (next.length < 8) fail(400, "گذرواژه باید حداقل ۸ نویسه باشد.");
      u.password = next;
      return done({ ok: true });
    }

    /* ── account ── */
    if (route("GET", "/me")) {
      const u = me();
      return done({
        user: { ...u, ...levelInfo(u.xp), createdAt: u.createdAt },
        profile: u.profile,
        avatar: u.avatar,
        prefs: u.prefs,
        unread: unreadCount(st, u.id),
        dueCards: dueCount(st, u.id),
        serverNow: now(),
      });
    }

    if (route("POST", "/presence")) {
      const u = me();
      u.lastSeenAt = iso(now());
      return done({ ok: true, serverNow: now() });
    }

    if (route("PATCH", "/profile")) {
      const u = me();
      if (typeof b.displayName === "string" && b.displayName.trim()) u.displayName = b.displayName.trim().slice(0, 40);
      for (const key of ["bio", "isPrivate", "showOnline", "allowFriendRequests"] as const) {
        if (key === "bio" && typeof b.bio === "string") u.profile.bio = b.bio.slice(0, 200);
        else if (typeof b[key] === "boolean") (u.profile as any)[key] = b[key];
      }
      return done({ ok: true });
    }

    if (route("PUT", "/preferences")) {
      const u = me();
      const next: UserPrefs = JSON.parse(JSON.stringify(u.prefs));
      for (const [k, v] of Object.entries(b)) {
        if (v && typeof v === "object" && !Array.isArray(v) && typeof (next as any)[k] === "object") {
          (next as any)[k] = { ...(next as any)[k], ...(v as object) };
        } else {
          (next as any)[k] = v;
        }
      }
      u.prefs = next;
      return done({ prefs: next });
    }

    if (route("GET", "/audio-presets")) {
      const u = me();
      return done({ presets: st.audioPresets.filter((x) => x.userId === u.id) });
    }
    if (route("POST", "/audio-presets")) {
      const u = me();
      const name = String(b.name ?? "").trim();
      if (!name) fail(400, "نام پریست لازم است.");
      if (st.audioPresets.filter((x) => x.userId === u.id).length >= 20) fail(400, "حداکثر ۲۰ پریست می‌توانید ذخیره کنید.");
      const preset = { id: uid(), userId: u.id, name: name.slice(0, 40), mix: b.mix as UserPrefs["lastMix"] };
      st.audioPresets.push(preset);
      return done({ preset });
    }
    if ((p = route("DELETE", "/audio-presets/:id"))) {
      const u = me();
      st.audioPresets = st.audioPresets.filter((x) => !(x.id === p!.id && x.userId === u.id));
      return done({ ok: true });
    }

    if (route("GET", "/notifications")) {
      const u = me();
      return done({ items: st.notifications.filter((n) => n.userId === u.id).sort((a, z) => z.createdAt.localeCompare(a.createdAt)).slice(0, 40) });
    }
    if (route("POST", "/notifications/read")) {
      const u = me();
      const ids = Array.isArray(b.ids) ? (b.ids as string[]) : null;
      for (const n of st.notifications) {
        if (n.userId !== u.id || n.readAt) continue;
        if (ids?.length && !ids.includes(n.id)) continue;
        n.readAt = iso(now());
      }
      return done({ ok: true });
    }

    /* ── avatar / shop / economy ── */
    if (route("GET", "/avatar")) {
      const u = me();
      return done({ avatar: u.avatar });
    }
    if (route("PUT", "/avatar")) {
      const u = me();
      const cfg = b as AvatarConfig;
      const owned = new Set([...CATALOG.filter((i) => i.price === 0).map((i) => i.key), ...st.inventory.filter((i) => i.userId === u.id).map((i) => i.itemKey)]);
      for (const key of itemKeysOf(cfg)) {
        if (!CATALOG.some((i) => i.key === key)) fail(400, "آیتم نامعتبر است.");
        if (!owned.has(key)) fail(403, "این آیتم را هنوز ندارید.");
      }
      u.avatar = cfg;
      rt.updateAvatar(u.id, cfg);
      return done({ avatar: cfg });
    }
    if (route("GET", "/shop")) {
      const u = me();
      const owned = new Set([...CATALOG.filter((i) => i.price === 0).map((i) => i.key), ...st.inventory.filter((i) => i.userId === u.id).map((i) => i.itemKey)]);
      const level = levelFromXp(u.xp);
      return done({ coins: u.coins, level, items: CATALOG.map((i) => ({ ...i, owned: owned.has(i.key), locked: level < i.unlockLevel })) });
    }
    if (route("POST", "/shop/buy")) {
      const u = me();
      const item = CATALOG.find((i) => i.key === b.key);
      if (!item) fail(404, "آیتم پیدا نشد.");
      if (levelFromXp(u.xp) < item!.unlockLevel) fail(403, `این آیتم از سطح ${item!.unlockLevel} باز می‌شود.`);
      if (st.inventory.some((i) => i.userId === u.id && i.itemKey === item!.key)) fail(409, "این آیتم را قبلاً دارید.");
      if (u.coins < item!.price) fail(402, "سکه کافی ندارید.");
      u.coins -= item!.price;
      st.inventory.push({ userId: u.id, itemKey: item!.key });
      st.transactions.push({ id: uid(), userId: u.id, kind: "purchase", refId: item!.key, coins: -item!.price, xp: 0, note: item!.name, createdAt: iso(now()) });
      return done({ ok: true });
    }
    if (route("GET", "/transactions")) {
      const u = me();
      return done({ items: st.transactions.filter((t) => t.userId === u.id).sort((a, z) => z.createdAt.localeCompare(a.createdAt)).slice(0, 50) });
    }
    if (route("GET", "/achievements")) {
      const u = me();
      const map = new Map(st.achievements.filter((a) => a.userId === u.id).map((a) => [a.key, a.unlockedAt]));
      return done({ items: ACHIEVEMENTS.map((a) => ({ ...a, unlockedAt: map.get(a.key) ?? null })) });
    }

    if (route("GET", "/admin/reports")) {
      const u = me();
      if (u.role !== "admin") fail(403, "دسترسی مجاز نیست.");
      return done({
        items: st.reports
          .slice()
          .sort((a, z) => Number(z.status === "open") - Number(a.status === "open") || z.createdAt.localeCompare(a.createdAt))
          .map((r) => ({
            id: r.id, reason: r.reason, status: r.status, resolution: r.resolution, createdAt: r.createdAt, roomId: r.roomId,
            reporter: st.users[r.reporterId]?.username ?? "—", target: st.users[r.targetUserId]?.username ?? "—", targetId: r.targetUserId,
          })),
      });
    }
    if ((p = route("POST", "/admin/reports/:id/resolve"))) {
      const u = me();
      if (u.role !== "admin") fail(403, "دسترسی مجاز نیست.");
      const r = st.reports.find((x) => x.id === p!.id);
      if (!r) fail(404, "گزارش پیدا نشد.");
      r!.status = "resolved";
      r!.resolution = String(b.resolution ?? "").slice(0, 300);
      return done({ ok: true });
    }

    /* ── focus ── */
    if (route("GET", "/focus/active")) {
      const u = me();
      const x = activeSession(u.id);
      return done({ session: x ? sessionView(x) : null, serverNow: now() });
    }
    if (route("POST", "/focus/start")) {
      const u = me();
      const kind = b.kind === "break" ? "break" : "focus";
      const mode = ["pomodoro", "stopwatch", "countdown", "custom"].includes(b.mode) ? b.mode : "pomodoro";
      const plannedSeconds = mode === "stopwatch" ? null : Math.max(60, Math.min(12 * 3600, Math.round(Number(b.plannedSeconds ?? 0)) || 1500));
      if (mode !== "stopwatch" && !plannedSeconds) fail(400, "مدت جلسه را مشخص کنید.");
      if (activeSession(u.id)) fail(409, "یک جلسه فعال دارید؛ ابتدا آن را پایان دهید.");
      if (b.subjectId && !st.subjects.some((x) => x.id === b.subjectId && x.userId === u.id)) fail(400, "موضوع انتخاب‌شده معتبر نیست.");
      if (b.topicId && !st.topics.some((x) => x.id === b.topicId && x.userId === u.id)) fail(400, "مبحث انتخاب‌شده معتبر نیست.");
      if (b.taskId && !st.tasks.some((x) => x.id === b.taskId && x.userId === u.id)) fail(400, "کار انتخاب‌شده معتبر نیست.");
      if (b.roomId && !memberOf(b.roomId, u.id)) fail(403, "عضو این اتاق نیستید.");
      const session: Session = {
        id: uid(), userId: u.id, kind, mode, status: "running",
        plannedSeconds, intention: String(b.intention ?? "").slice(0, 160),
        subjectId: b.subjectId ?? null, topicId: b.topicId ?? null, taskId: b.taskId ?? null, roomId: b.roomId ?? null,
        startedAt: iso(now()), lastResumedAt: iso(now()), accumulatedMs: 0, focusSeconds: 0,
        endedAt: null, xpAwarded: 0, coinsAwarded: 0,
      };
      st.sessions.push(session);
      return done({ session: sessionView(session) });
    }

    if ((p = route("POST", "/focus/pause")) || (p = route("POST", "/focus/resume"))) {
      const u = me();
      const x = activeSession(u.id);
      if (!x) fail(404, "جلسه فعالی وجود ندارد.");
      const wantRunning = segs[segs.length - 1] === "resume";
      if ((wantRunning && x!.status !== "paused") || (!wantRunning && x!.status !== "running")) fail(409, "وضعیت جلسه این عملیات را اجازه نمی‌دهد.");
      if (wantRunning) {
        x!.status = "running";
        x!.lastResumedAt = iso(now());
      } else {
        x!.accumulatedMs = measuredMs(x!);
        x!.lastResumedAt = null;
        x!.status = "paused";
      }
      return done({ session: sessionView(x!) });
    }

    if (route("POST", "/focus/finish")) {
      const u = me();
      const x = activeSession(u.id);
      if (!x) fail(404, "جلسه فعالی وجود ندارد (ممکن است قبلاً پایان یافته باشد).");
      const at = now();
      let ms = measuredMs(x!, at);
      if (x!.plannedSeconds) ms = Math.min(ms, x!.plannedSeconds * 1000);
      const reason = b.reason === "complete" ? "complete" : "stop";
      if (reason === "complete" && x!.plannedSeconds && ms < x!.plannedSeconds * 1000 - 2500) fail(400, "زمان برنامه‌ریزی‌شده هنوز تمام نشده است.");
      const seconds = Math.floor(ms / 1000);
      x!.status = reason === "complete" ? "completed" : "stopped";
      x!.accumulatedMs = ms;
      x!.lastResumedAt = null;
      x!.endedAt = iso(at);
      x!.focusSeconds = seconds;
      let reward = { xp: 0, coins: 0, reason: null as string | null };
      if (x!.kind === "focus") {
        reward = rewardFocusSession(u, x!.id, seconds);
        x!.xpAwarded = reward.xp;
        x!.coinsAwarded = reward.coins;
        evaluateGoals(u);
      }
      return done({ session: sessionView(x!), reward });
    }

    if (route("POST", "/focus/reset")) {
      const u = me();
      const x = activeSession(u.id);
      if (!x) fail(404, "جلسه فعالی وجود ندارد.");
      st.sessions = st.sessions.filter((z) => z.id !== x!.id);
      return done({ ok: true });
    }

    if (route("GET", "/focus/history")) {
      const u = me();
      const limit = Math.min(100, Math.max(1, Number(q.get("limit") ?? 30)));
      const items = st.sessions
        .filter((x) => x.userId === u.id && (x.status === "completed" || x.status === "stopped"))
        .sort((a, z) => (z.startedAt > a.startedAt ? 1 : -1))
        .slice(0, limit)
        .map((x) => ({
          id: x.id, kind: x.kind, mode: x.mode, status: x.status, plannedSeconds: x.plannedSeconds,
          focusSeconds: x.focusSeconds, intention: x.intention, startedAt: x.startedAt, endedAt: x.endedAt,
          xp: x.xpAwarded, coins: x.coinsAwarded,
          subject: st.subjects.find((sub) => sub.id === x.subjectId)?.name ?? null,
          topic: st.topics.find((t) => t.id === x.topicId)?.name ?? null,
        }));
      return done({ items });
    }

    if (route("GET", "/focus/presets")) {
      const u = me();
      return done({ items: st.focusPresets.filter((x) => x.userId === u.id) });
    }
    if (route("POST", "/focus/presets")) {
      const u = me();
      const item = {
        id: uid(), userId: u.id, name: String(b.name ?? "").trim().slice(0, 40),
        mode: String(b.mode ?? "pomodoro"), focusMinutes: Number(b.focusMinutes ?? 25),
        breakMinutes: Number(b.breakMinutes ?? 5), longBreakMinutes: Number(b.longBreakMinutes ?? 15),
      };
      if (!item.name) fail(400, "نام پریست لازم است.");
      st.focusPresets.push(item);
      return done({ item });
    }
    if ((p = route("DELETE", "/focus/presets/:id"))) {
      const u = me();
      st.focusPresets = st.focusPresets.filter((x) => !(x.id === p!.id && x.userId === u.id));
      return done({ ok: true });
    }

    /* ── subjects / topics ── */
    if (route("GET", "/subjects")) {
      const u = me();
      const items = st.subjects
        .filter((x) => x.userId === u.id && !x.archived)
        .sort((a, z) => a.createdAt.localeCompare(z.createdAt))
        .map((sub) => ({
          ...sub,
          topics: st.topics.filter((t) => t.subjectId === sub.id && t.userId === u.id),
          focusMinutes: Math.floor(st.sessions.filter((x) => x.userId === u.id && x.kind === "focus" && x.subjectId === sub.id).reduce((a, x) => a + x.focusSeconds, 0) / 60),
          cards: st.cards.filter((c) => c.userId === u.id && c.subjectId === sub.id).length,
        }));
      return done({ items });
    }
    if (route("POST", "/subjects")) {
      const u = me();
      const name = String(b.name ?? "").trim();
      if (!name) fail(400, "نام موضوع لازم است.");
      if (st.subjects.filter((x) => x.userId === u.id).length >= 60) fail(400, "حداکثر ۶۰ موضوع مجاز است.");
      const item = { id: uid(), userId: u.id, name: name.slice(0, 60), color: /^#[0-9a-fA-F]{6}$/.test(String(b.color)) ? String(b.color) : "#7CC7EE", archived: false, createdAt: iso(now()) };
      st.subjects.push(item);
      return done({ item });
    }
    if ((p = route("PATCH", "/subjects/:id"))) {
      const u = me();
      const sub = st.subjects.find((x) => x.id === p!.id && x.userId === u.id);
      if (!sub) fail(404, "موضوع پیدا نشد.");
      if (typeof b.name === "string" && b.name.trim()) sub!.name = b.name.trim().slice(0, 60);
      if (typeof b.color === "string" && /^#[0-9a-fA-F]{6}$/.test(b.color)) sub!.color = b.color;
      return done({ ok: true });
    }
    if ((p = route("DELETE", "/subjects/:id"))) {
      const u = me();
      st.subjects = st.subjects.filter((x) => !(x.id === p!.id && x.userId === u.id));
      st.topics = st.topics.filter((t) => t.subjectId !== p!.id);
      return done({ ok: true });
    }
    if ((p = route("POST", "/subjects/:id/topics"))) {
      const u = me();
      const sub = st.subjects.find((x) => x.id === p!.id && x.userId === u.id);
      if (!sub) fail(400, "موضوع یا مبحث نامعتبر است.");
      const name = String(b.name ?? "").trim();
      if (!name) fail(400, "نام مبحث لازم است.");
      const item = { id: uid(), userId: u.id, subjectId: sub!.id, name: name.slice(0, 80), difficult: false, needsReview: false, understanding: 0, createdAt: iso(now()) };
      st.topics.push(item);
      return done({ item });
    }
    if ((p = route("PATCH", "/topics/:id"))) {
      const u = me();
      const t = st.topics.find((x) => x.id === p!.id && x.userId === u.id);
      if (!t) fail(404, "مبحث پیدا نشد.");
      if (typeof b.name === "string" && b.name.trim()) t!.name = b.name.trim().slice(0, 80);
      if (typeof b.difficult === "boolean") t!.difficult = b.difficult;
      if (typeof b.needsReview === "boolean") t!.needsReview = b.needsReview;
      if (typeof b.understanding === "number") t!.understanding = Math.max(0, Math.min(5, Math.round(b.understanding)));
      return done({ ok: true });
    }
    if ((p = route("DELETE", "/topics/:id"))) {
      const u = me();
      st.topics = st.topics.filter((x) => !(x.id === p!.id && x.userId === u.id));
      return done({ ok: true });
    }

    /* ── tasks ── */
    if (route("GET", "/tasks")) {
      const u = me();
      const items = st.tasks
        .filter((x) => x.userId === u.id)
        .sort((a, z) => Number(a.done) - Number(z.done) || z.createdAt.localeCompare(a.createdAt))
        .slice(0, 100);
      return done({ items });
    }
    if (route("POST", "/tasks")) {
      const u = me();
      const title = String(b.title ?? "").trim();
      if (!title) fail(400, "عنوان کار لازم است.");
      const item = { id: uid(), userId: u.id, title: title.slice(0, 120), done: false, subjectId: b.subjectId ?? null, topicId: b.topicId ?? null, createdAt: iso(now()) };
      st.tasks.push(item);
      return done({ item });
    }
    if ((p = route("PATCH", "/tasks/:id"))) {
      const u = me();
      const t = st.tasks.find((x) => x.id === p!.id && x.userId === u.id);
      if (!t) fail(404, "کار پیدا نشد.");
      t!.done = !!b.done;
      return done({ ok: true });
    }
    if ((p = route("DELETE", "/tasks/:id"))) {
      const u = me();
      st.tasks = st.tasks.filter((x) => !(x.id === p!.id && x.userId === u.id));
      return done({ ok: true });
    }

    /* ── goals ── */
    if (route("GET", "/goals")) {
      const u = me();
      evaluateGoals(u);
      const items = st.goals
        .filter((g) => g.userId === u.id)
        .sort((a, z) => z.createdAt.localeCompare(a.createdAt))
        .slice(0, 80)
        .map((g) => ({
          ...g,
          subject: st.subjects.find((x) => x.id === g.subjectId)?.name ?? null,
          progress: goalProgress(u, g),
          expired: !g.completedAt && new Date(g.endsAt).getTime() < now(),
        }));
      return done({ items });
    }
    if (route("POST", "/goals")) {
      const u = me();
      const title = String(b.title ?? "").trim();
      if (!title) fail(400, "عنوان هدف لازم است.");
      const kind = ["daily", "weekly", "long_term"].includes(b.kind) ? b.kind : "daily";
      const metric = ["focus_minutes", "sessions", "reviews", "manual"].includes(b.metric) ? b.metric : "focus_minutes";
      const target = Math.max(1, Math.min(100000, Math.round(Number(b.target ?? 1)) || 1));
      const at = now();
      let start = at;
      let end = at + 30 * DAY;
      if (kind === "daily") { start = startOfLocalDay(at); end = start + DAY; }
      else if (kind === "weekly") { start = startOfLocalWeek(at); end = start + 7 * DAY; }
      else { end = at + Math.max(1, Math.min(365, Number(b.days) || 30)) * DAY; }
      const item = { id: uid(), userId: u.id, title: title.slice(0, 100), kind, metric, target, subjectId: b.subjectId ?? null, startsAt: iso(start), endsAt: iso(end), completedAt: null, createdAt: iso(at) };
      st.goals.push(item);
      return done({ item });
    }
    if ((p = route("POST", "/goals/:id/complete"))) {
      const u = me();
      const g = st.goals.find((x) => x.id === p!.id && x.userId === u.id);
      if (!g) fail(404, "هدف پیدا نشد.");
      if (g!.metric !== "manual") fail(400, "پیشرفت این هدف خودکار محاسبه می‌شود.");
      if (!g!.completedAt) {
        g!.completedAt = iso(now());
        rewardGoal(u, g!.id);
      }
      return done({ ok: true });
    }
    if ((p = route("DELETE", "/goals/:id"))) {
      const u = me();
      st.goals = st.goals.filter((x) => !(x.id === p!.id && x.userId === u.id));
      return done({ ok: true });
    }

    /* ── weekly plan ── */
    if (route("GET", "/plan")) {
      const u = me();
      const dayStart = startOfLocalDay(now());
      const today = weekDayIndex(now());
      const items = st.planItems
        .filter((x) => x.userId === u.id)
        .sort((a, z) => a.weekday - z.weekday)
        .map((x) => {
          const sub = st.subjects.find((y) => y.id === x.subjectId);
          const doneSeconds = st.sessions
            .filter((y) => y.userId === u.id && y.kind === "focus" && y.endedAt && new Date(y.endedAt).getTime() >= dayStart && y.subjectId === x.subjectId)
            .reduce((a, y) => a + y.focusSeconds, 0);
          return { ...x, subject: sub?.name ?? null, color: sub?.color ?? null, doneMinutes: x.weekday === today ? Math.floor(doneSeconds / 60) : null };
        });
      return done({ today, items });
    }
    if (route("POST", "/plan")) {
      const u = me();
      const item = {
        id: uid(), userId: u.id,
        weekday: Math.max(0, Math.min(6, Math.round(Number(b.weekday ?? 0)))),
        subjectId: b.subjectId ?? null,
        minutes: Math.max(5, Math.min(720, Math.round(Number(b.minutes ?? 30)))),
        note: String(b.note ?? "").slice(0, 120),
      };
      st.planItems.push(item);
      return done({ item });
    }
    if ((p = route("DELETE", "/plan/:id"))) {
      const u = me();
      st.planItems = st.planItems.filter((x) => !(x.id === p!.id && x.userId === u.id));
      return done({ ok: true });
    }

    /* ── notes ── */
    if (route("GET", "/notes")) {
      const u = me();
      const items = st.notes
        .filter((x) => x.userId === u.id)
        .sort((a, z) => z.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 100)
        .map((x) => ({ ...x, subject: st.subjects.find((sub) => sub.id === x.subjectId)?.name ?? null }));
      return done({ items });
    }
    const noteBody = () => ({
      title: String(b.title ?? "").trim().slice(0, 100),
      body: String(b.body ?? "").slice(0, 20000),
      kind: (b.kind === "explanation" ? "explanation" : "note") as "note" | "explanation",
      subjectId: (b.subjectId ?? null) as string | null,
      topicId: (b.topicId ?? null) as string | null,
    });
    if (route("POST", "/notes")) {
      const u = me();
      const data = noteBody();
      if (!data.title) fail(400, "عنوان یادداشت لازم است.");
      const item = { id: uid(), userId: u.id, ...data, createdAt: iso(now()), updatedAt: iso(now()) };
      st.notes.push(item);
      return done({ item });
    }
    if ((p = route("PUT", "/notes/:id"))) {
      const u = me();
      const n = st.notes.find((x) => x.id === p!.id && x.userId === u.id);
      if (!n) fail(404, "یادداشت پیدا نشد.");
      Object.assign(n!, noteBody(), { updatedAt: iso(now()) });
      return done({ ok: true });
    }
    if ((p = route("DELETE", "/notes/:id"))) {
      const u = me();
      st.notes = st.notes.filter((x) => !(x.id === p!.id && x.userId === u.id));
      return done({ ok: true });
    }

    /* ── flashcards ── */
    if (route("GET", "/cards")) {
      const u = me();
      const items = st.cards
        .filter((x) => x.userId === u.id)
        .sort((a, z) => a.dueAt.localeCompare(z.dueAt))
        .slice(0, 300)
        .map((x) => ({ ...x, subject: st.subjects.find((sub) => sub.id === x.subjectId)?.name ?? null }));
      return done({ items });
    }
    if (route("GET", "/cards/due")) {
      const u = me();
      const subjectId = q.get("subjectId");
      const due = st.cards.filter((c) => c.userId === u.id && new Date(c.dueAt).getTime() <= now() && (!subjectId || c.subjectId === subjectId));
      const items = due
        .slice()
        .sort((a, z) => Number(z.difficult) - Number(a.difficult) || a.dueAt.localeCompare(z.dueAt))
        .slice(0, 30)
        .map((x) => ({ ...x, subject: st.subjects.find((sub) => sub.id === x.subjectId)?.name ?? null }));
      return done({ items, totalDue: due.length });
    }
    if (route("POST", "/cards")) {
      const u = me();
      const front = String(b.front ?? "").trim();
      const back = String(b.back ?? "").trim();
      if (!front || !back) fail(400, "پرسش و پاسخ کارت لازم است.");
      const item: Card = {
        id: uid(), userId: u.id, front: front.slice(0, 500), back: back.slice(0, 1000),
        subjectId: b.subjectId ?? null, topicId: b.topicId ?? null, difficult: !!b.difficult,
        ease: u.prefs.srs?.startEase ?? DEFAULT_PREFS.srs.startEase,
        intervalDays: 0, reps: 0, lapses: 0, dueAt: iso(now()), createdAt: iso(now()),
      };
      st.cards.push(item);
      return done({ item });
    }
    if ((p = route("PATCH", "/cards/:id"))) {
      const u = me();
      const c = st.cards.find((x) => x.id === p!.id && x.userId === u.id);
      if (!c) fail(404, "کارت پیدا نشد.");
      if (typeof b.front === "string" && b.front.trim()) c!.front = b.front.trim().slice(0, 500);
      if (typeof b.back === "string" && b.back.trim()) c!.back = b.back.trim().slice(0, 1000);
      if (typeof b.difficult === "boolean") c!.difficult = b.difficult;
      return done({ ok: true });
    }
    if ((p = route("DELETE", "/cards/:id"))) {
      const u = me();
      st.cards = st.cards.filter((x) => !(x.id === p!.id && x.userId === u.id));
      return done({ ok: true });
    }
    if ((p = route("POST", "/cards/:id/review"))) {
      const u = me();
      const card = st.cards.find((x) => x.id === p!.id && x.userId === u.id);
      if (!card) fail(404, "کارت پیدا نشد.");
      if (new Date(card!.dueAt).getTime() > now()) fail(409, "موعد مرور این کارت هنوز نرسیده است.");
      const rating = Math.max(1, Math.min(4, Math.round(Number(b.rating ?? 3))));
      const cfg = { ...DEFAULT_PREFS.srs, ...(u.prefs.srs ?? {}) };
      const next = schedule(card!, rating, cfg);
      Object.assign(card!, next);
      const review = { id: uid(), userId: u.id, cardId: card!.id, rating, selfExplanation: b.selfExplanation ? String(b.selfExplanation).slice(0, 600) : null, intervalAfterDays: next.intervalDays, createdAt: iso(now()) };
      st.reviews.push(review);
      const xp = rewardReview(u, review.id);
      evaluateGoals(u);
      checkAchievements(u);
      return done({ next: { dueAt: next.dueAt, intervalDays: next.intervalDays }, xp });
    }

    /* ── stats ── */
    if (route("GET", "/stats")) {
      const u = me();
      return done(statsView(u));
    }

    /* ── social ── */
    if (route("GET", "/users/search")) {
      const u = me();
      const text = String(q.get("q") ?? "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);
      if (text.length < 2) return done({ items: [] });
      const items = Object.values(st.users)
        .filter((x) => x.id !== u.id && x.username.toLowerCase().startsWith(text) && !isBlockedEitherWay(u.id, x.id))
        .filter((x) => !x.profile.isPrivate || x.username.toLowerCase() === text)
        .slice(0, 10)
        .map(presenceOf);
      return done({ items });
    }

    if (route("GET", "/friends")) {
      const u = me();
      const rows = st.friendships.filter((f) => f.requesterId === u.id || f.addresseeId === u.id);
      const decorate = (id: string) => {
        const person = st.users[id];
        if (!person) return null;
        const base = presenceOf(person);
        const room = base.roomId ? st.rooms.find((r) => r.id === base.roomId && r.visibility === "public" && !r.closedAt) : null;
        return { ...base, room: room ? { id: room.id, name: room.name } : null };
      };
      const accepted = rows.filter((f) => f.status === "accepted").map((f) => decorate(f.requesterId === u.id ? f.addresseeId : f.requesterId)).filter(Boolean) as NonNullable<ReturnType<typeof decorate>>[];
      return done({
        friends: accepted.sort((a, z) => Number(z.online) - Number(a.online)),
        incoming: rows.filter((f) => f.status === "pending" && f.addresseeId === u.id).map((f) => ({ requestId: f.id, ...decorate(f.requesterId)! })),
        outgoing: rows.filter((f) => f.status === "pending" && f.requesterId === u.id).map((f) => ({ requestId: f.id, ...decorate(f.addresseeId)! })),
        blocked: st.blocks.filter((x) => x.blockerId === u.id).map((x) => ({ id: x.blockedId, username: st.users[x.blockedId]?.username ?? "—", displayName: st.users[x.blockedId]?.displayName ?? "—" })),
      });
    }

    if (route("POST", "/friends/request")) {
      const u = me();
      const username = String(b.username ?? "").trim().toLowerCase();
      const target = Object.values(st.users).find((x) => x.username.toLowerCase() === username);
      if (!target) fail(404, "کاربری با این نام پیدا نشد.");
      if (target!.id === u.id) fail(400, "نمی‌توانید به خودتان درخواست دهید.");
      if (isBlockedEitherWay(u.id, target!.id)) fail(403, "ارسال درخواست به این کاربر ممکن نیست.");
      if (!target!.profile.allowFriendRequests) fail(403, "این کاربر درخواست دوستی نمی‌پذیرد.");
      const existing = st.friendships.find((f) => (f.requesterId === u.id && f.addresseeId === target!.id) || (f.requesterId === target!.id && f.addresseeId === u.id));
      if (existing) {
        if (existing.status === "accepted") fail(409, "از قبل دوست هستید.");
        if (existing.requesterId === u.id) fail(409, "درخواست قبلاً ارسال شده است.");
        existing.status = "accepted";
        notify(target!.id, "friend", `${u.displayName} درخواست شما را پذیرفت`, "", "/friends");
        checkAchievements(u);
        checkAchievements(target!);
        return done({ status: "accepted" });
      }
      st.friendships.push({ id: uid(), requesterId: u.id, addresseeId: target!.id, status: "pending", createdAt: iso(now()) });
      notify(target!.id, "friend", `${u.displayName} درخواست دوستی فرستاد`, `@${u.username}`, "/friends");
      return done({ status: "pending" });
    }

    if ((p = route("POST", "/friends/:id/accept"))) {
      const u = me();
      const f = st.friendships.find((x) => x.id === p!.id && x.addresseeId === u.id && x.status === "pending");
      if (!f) fail(404, "درخواست پیدا نشد.");
      f!.status = "accepted";
      notify(f!.requesterId, "friend", `${u.displayName} درخواست شما را پذیرفت`, "", "/friends");
      checkAchievements(u);
      const other = st.users[f!.requesterId];
      if (other) checkAchievements(other);
      return done({ ok: true });
    }
    if ((p = route("POST", "/friends/:id/decline"))) {
      const u = me();
      st.friendships = st.friendships.filter((x) => !(x.id === p!.id && (x.addresseeId === u.id || x.requesterId === u.id) && x.status === "pending"));
      return done({ ok: true });
    }
    if ((p = route("DELETE", "/friends/:userId"))) {
      const u = me();
      st.friendships = st.friendships.filter((x) => !((x.requesterId === u.id && x.addresseeId === p!.userId) || (x.requesterId === p!.userId && x.addresseeId === u.id)));
      return done({ ok: true });
    }

    if (route("POST", "/blocks")) {
      const u = me();
      if (b.userId === u.id) fail(400, "نمی‌توانید خودتان را مسدود کنید.");
      if (!st.blocks.some((x) => x.blockerId === u.id && x.blockedId === b.userId)) st.blocks.push({ blockerId: u.id, blockedId: b.userId });
      st.friendships = st.friendships.filter((x) => !((x.requesterId === u.id && x.addresseeId === b.userId) || (x.requesterId === b.userId && x.addresseeId === u.id)));
      const roomId = rt.currentRoomOf(u.id);
      if (roomId) rt.updateBlockedFor(roomId, u.id, st.blocks.filter((x) => x.blockerId === u.id).map((x) => x.blockedId));
      return done({ ok: true });
    }
    if ((p = route("DELETE", "/blocks/:userId"))) {
      const u = me();
      st.blocks = st.blocks.filter((x) => !(x.blockerId === u.id && x.blockedId === p!.userId));
      const roomId = rt.currentRoomOf(u.id);
      if (roomId) rt.updateBlockedFor(roomId, u.id, st.blocks.filter((x) => x.blockerId === u.id).map((x) => x.blockedId));
      return done({ ok: true });
    }

    if (route("POST", "/reports")) {
      const u = me();
      if (b.targetUserId === u.id) fail(400, "گزارش خود امکان‌پذیر نیست.");
      const reason = String(b.reason ?? "").trim();
      if (reason.length < 5) fail(400, "دلیل گزارش را کامل‌تر بنویسید.");
      st.reports.push({ id: uid(), reporterId: u.id, targetUserId: b.targetUserId, roomId: b.roomId ?? null, reason: reason.slice(0, 300), status: "open", resolution: null, createdAt: iso(now()) });
      return done({ ok: true });
    }

    if (route("GET", "/invitations")) {
      const u = me();
      const items = st.invitations
        .filter((i) => i.toUserId === u.id && i.status === "pending")
        .sort((a, z) => z.createdAt.localeCompare(a.createdAt))
        .slice(0, 30)
        .map((i) => ({
          id: i.id, kind: i.kind, targetId: i.targetId, createdAt: i.createdAt,
          from: st.users[i.fromUserId]?.displayName ?? "—",
          targetName: (i.kind === "room" ? st.rooms.find((r) => r.id === i.targetId)?.name : st.parties.find((x) => x.id === i.targetId)?.name) ?? "—",
        }));
      return done({ items });
    }
    if ((p = route("POST", "/invitations/:id/accept"))) {
      const u = me();
      const inv = st.invitations.find((i) => i.id === p!.id && i.toUserId === u.id && i.status === "pending");
      if (!inv) fail(404, "دعوت‌نامه پیدا نشد.");
      inv!.status = "accepted";
      if (inv!.kind === "party") {
        if (!st.partyMembers.some((m) => m.partyId === inv!.targetId && m.userId === u.id)) st.partyMembers.push({ partyId: inv!.targetId, userId: u.id, joinedAt: iso(now()) });
      } else if (!memberOf(inv!.targetId, u.id)) {
        st.roomMembers.push({ roomId: inv!.targetId, userId: u.id, role: "member", status: "active", mutedUntil: null, joinedAt: iso(now()) });
      }
      return done({ kind: inv!.kind, targetId: inv!.targetId });
    }
    if ((p = route("POST", "/invitations/:id/decline"))) {
      const u = me();
      const inv = st.invitations.find((i) => i.id === p!.id && i.toUserId === u.id);
      if (inv) inv.status = "declined";
      return done({ ok: true });
    }

    /* ── parties ── */
    if (route("GET", "/parties")) {
      const u = me();
      const items = st.parties
        .filter((party) => st.partyMembers.some((m) => m.partyId === party.id && m.userId === u.id))
        .map((party) => {
          const room = party.roomId ? st.rooms.find((r) => r.id === party.roomId && !r.closedAt) : null;
          const members = st.partyMembers.filter((m) => m.partyId === party.id).map((m) => st.users[m.userId]).filter(Boolean).map((x) => presenceOf(x!));
          return { id: party.id, name: party.name, leaderId: party.leaderId, room: room ? { id: room.id, name: room.name } : null, members };
        });
      return done({ items });
    }
    if (route("POST", "/parties")) {
      const u = me();
      const name = String(b.name ?? "").trim();
      if (name.length < 2) fail(400, "نام پارتی کوتاه است.");
      if (st.parties.filter((x) => x.leaderId === u.id).length >= 5) fail(400, "حداکثر ۵ پارتی می‌توانید داشته باشید.");
      const party = { id: uid(), name: name.slice(0, 40), leaderId: u.id, roomId: null, createdAt: iso(now()) };
      st.parties.push(party);
      st.partyMembers.push({ partyId: party.id, userId: u.id, joinedAt: iso(now()) });
      return done({ item: party });
    }
    if ((p = route("POST", "/parties/:id/invite"))) {
      const u = me();
      const party = st.parties.find((x) => x.id === p!.id && x.leaderId === u.id);
      if (!party) fail(403, "فقط رهبر پارتی مجاز به این کار است.");
      if (!areFriends(u.id, b.userId)) fail(403, "فقط دوستان را می‌توانید دعوت کنید.");
      if (isBlockedEitherWay(u.id, b.userId)) fail(403, "دعوت ممکن نیست.");
      if (st.partyMembers.some((m) => m.partyId === party!.id && m.userId === b.userId)) fail(409, "این کاربر عضو پارتی است.");
      st.invitations = st.invitations.filter((i) => !(i.kind === "party" && i.targetId === party!.id && i.toUserId === b.userId));
      st.invitations.push({ id: uid(), kind: "party", targetId: party!.id, fromUserId: u.id, toUserId: b.userId, status: "pending", createdAt: iso(now()) });
      notify(b.userId, "invite", `دعوت به پارتی «${party!.name}»`, `از طرف ${u.displayName}`, "/friends");
      return done({ ok: true });
    }
    if ((p = route("POST", "/parties/:id/leave"))) {
      const u = me();
      st.partyMembers = st.partyMembers.filter((m) => !(m.partyId === p!.id && m.userId === u.id));
      const left = st.partyMembers.filter((m) => m.partyId === p!.id).sort((a, z) => a.joinedAt.localeCompare(z.joinedAt));
      const party = st.parties.find((x) => x.id === p!.id);
      if (!left.length) st.parties = st.parties.filter((x) => x.id !== p!.id);
      else if (party && party.leaderId === u.id) party.leaderId = left[0].userId;
      return done({ ok: true });
    }
    if ((p = route("POST", "/parties/:id/kick/:userId"))) {
      const u = me();
      const party = st.parties.find((x) => x.id === p!.id && x.leaderId === u.id);
      if (!party) fail(403, "فقط رهبر پارتی مجاز به این کار است.");
      if (p!.userId === u.id) fail(400, "نمی‌توانید خودتان را حذف کنید.");
      st.partyMembers = st.partyMembers.filter((m) => !(m.partyId === party!.id && m.userId === p!.userId));
      return done({ ok: true });
    }
    if ((p = route("DELETE", "/parties/:id"))) {
      const u = me();
      const party = st.parties.find((x) => x.id === p!.id && x.leaderId === u.id);
      if (!party) fail(403, "فقط رهبر پارتی مجاز به این کار است.");
      st.parties = st.parties.filter((x) => x.id !== party!.id);
      st.partyMembers = st.partyMembers.filter((m) => m.partyId !== party!.id);
      return done({ ok: true });
    }
    if ((p = route("POST", "/parties/:id/room"))) {
      const u = me();
      const party = st.parties.find((x) => x.id === p!.id && x.leaderId === u.id);
      if (!party) fail(403, "فقط رهبر پارتی مجاز به این کار است.");
      if (party!.roomId) {
        const existing = st.rooms.find((r) => r.id === party!.roomId && !r.closedAt);
        if (existing) return done({ roomId: existing.id });
      }
      const room = createRoomRow(u, { name: `پارتی ${party!.name}`, environment: String(b.environment ?? "group_hall"), visibility: "private", maxMembers: 12 });
      party!.roomId = room.id;
      for (const m of st.partyMembers.filter((x) => x.partyId === party!.id)) {
        if (m.userId === u.id) continue;
        if (!memberOf(room.id, m.userId)) st.roomMembers.push({ roomId: room.id, userId: m.userId, role: "member", status: "active", mutedUntil: null, joinedAt: iso(now()) });
        notify(m.userId, "invite", `اتاق پارتی «${party!.name}» باز شد`, `${u.displayName} شما را به مطالعه گروهی دعوت می‌کند`, `/rooms/view/?id=${room.id}`);
      }
      return done({ roomId: room.id });
    }

    /* ── rooms ── */
    if (route("GET", "/rooms")) {
      const u = me();
      const scope = q.get("scope") === "mine" ? "mine" : "public";
      if (scope === "public") {
        const items = st.rooms
          .filter((r) => r.visibility === "public" && !r.closedAt && !r.isPersonal)
          .sort((a, z) => z.createdAt.localeCompare(a.createdAt))
          .slice(0, 60)
          .map((r) => {
            const view = roomView(r, roomOnline(r.id), st.users[r.ownerId]?.displayName);
            return { ...view, code: undefined };
          });
        items.sort((a, z) => z.online - a.online);
        return done({ items });
      }
      const items = st.roomMembers
        .filter((m) => m.userId === u.id && m.status === "active")
        .map((m) => ({ m, room: st.rooms.find((r) => r.id === m.roomId) }))
        .filter((x) => x.room && !x.room.closedAt)
        .map(({ m, room }) => ({
          ...roomView(room!, roomOnline(room!.id), st.users[room!.ownerId]?.displayName),
          role: m.role,
          code: m.role === "member" && room!.visibility === "private" ? undefined : room!.code,
        }));
      return done({ items });
    }

    if (route("POST", "/rooms")) {
      const u = me();
      const name = String(b.name ?? "").trim();
      if (name.length < 2) fail(400, "نام اتاق کوتاه است.");
      const room = createRoomRow(u, {
        name: name.slice(0, 48), environment: String(b.environment ?? "grand_library"),
        visibility: b.visibility === "public" ? "public" : "private",
        maxMembers: Math.max(2, Math.min(24, Number(b.maxMembers) || 12)),
      });
      return done({ room: roomView(room, 1) });
    }

    if (route("POST", "/rooms/solo")) {
      const u = me();
      if (!isEnvId(String(b.environment ?? ""))) fail(400, "محیط نامعتبر است.");
      const env = String(b.environment) as EnvId;
      const existing = st.rooms.find((r) => r.ownerId === u.id && r.isPersonal && r.environment === env && !r.closedAt);
      if (existing) {
        if (!memberOf(existing.id, u.id)) st.roomMembers.push({ roomId: existing.id, userId: u.id, role: "owner", status: "active", mutedUntil: null, joinedAt: iso(now()) });
        return done({ roomId: existing.id });
      }
      const room = createRoomRow(u, { name: `${ENV_META[env].name} (شخصی)`, environment: env, visibility: "private", maxMembers: 4, personal: true });
      return done({ roomId: room.id });
    }

    if (route("POST", "/rooms/join-code")) {
      const u = me();
      const code = String(b.code ?? "").trim().toUpperCase();
      if (!/^[A-Z0-9]{6}$/.test(code)) fail(400, "کد دعوت شش نویسه‌ای است.");
      const room = st.rooms.find((r) => r.code === code && !r.closedAt);
      if (!room) fail(404, "اتاقی با این کد پیدا نشد.");
      const m = memberOf(room!.id, u.id);
      if (m?.status === "banned") fail(403, "شما از این اتاق مسدود شده‌اید.");
      if (!m) st.roomMembers.push({ roomId: room!.id, userId: u.id, role: "member", status: "active", mutedUntil: null, joinedAt: iso(now()) });
      enterRoom(room!, u);
      return done({ roomId: room!.id });
    }

    if ((p = route("POST", "/rooms/:id/join"))) {
      const u = me();
      const room = roomById(p!.id);
      enterRoom(room, u);
      return done({ roomId: room.id });
    }

    if ((p = route("GET", "/rooms/:id"))) {
      const u = me();
      const room = roomById(p!.id);
      const m = memberOf(room.id, u.id);
      if (!m && room.visibility === "private") fail(403, "دسترسی ندارید.");
      const members = st.roomMembers
        .filter((x) => x.roomId === room.id)
        .sort((a, z) => a.joinedAt.localeCompare(z.joinedAt))
        .map((x) => ({ userId: x.userId, name: st.users[x.userId]?.displayName ?? "کاربر", username: st.users[x.userId]?.username ?? "", role: x.role, status: x.status, mutedUntil: x.mutedUntil }));
      return done({
        room: { ...roomView(room, roomOnline(room.id), st.users[room.ownerId]?.displayName), code: m && (m.role !== "member" || room.visibility === "public") ? room.code : undefined },
        role: m?.role ?? null, members, timer: room.timer,
      });
    }

    if ((p = route("POST", "/rooms/:id/leave"))) {
      const u = me();
      const room = roomById(p!.id);
      const m = memberOf(room.id, u.id);
      rt.kick(room.id, u.id, "left");
      if (m && m.role !== "owner") st.roomMembers = st.roomMembers.filter((x) => !(x.roomId === room.id && x.userId === u.id && x.status === "active"));
      return done({ ok: true });
    }
    if ((p = route("POST", "/rooms/:id/exit"))) {
      const u = me();
      rt.kick(p!.id, u.id, "left");
      return done({ ok: true });
    }
    if ((p = route("DELETE", "/rooms/:id"))) {
      const u = me();
      const room = roomById(p!.id);
      requireManager(room.id, u.id, true);
      room.closedAt = iso(now());
      for (const m of st.roomMembers.filter((x) => x.roomId === room.id)) rt.kick(room.id, m.userId, "closed");
      return done({ ok: true });
    }

    if ((p = route("POST", "/rooms/:id/move"))) {
      const u = me();
      roomById(p!.id);
      if (!memberOf(p!.id, u.id)) fail(403, "عضو اتاق نیستید.");
      // movement is client-authoritative in the static build
      return done({ ok: true, x: Number(b.x ?? 0), z: Number(b.z ?? 0) });
    }
    if ((p = route("POST", "/rooms/:id/seat"))) {
      const u = me();
      roomById(p!.id);
      if (!memberOf(p!.id, u.id)) fail(403, "عضو اتاق نیستید.");
      try {
        return done(rt.seat(p!.id, u.id, String(b.seatId ?? "")));
      } catch (e) {
        fail((e as { status?: number }).status ?? 400, (e as Error).message);
      }
    }
    if ((p = route("POST", "/rooms/:id/stand"))) {
      const u = me();
      try {
        return done(rt.stand(p!.id, u.id));
      } catch (e) {
        fail((e as { status?: number }).status ?? 400, (e as Error).message);
      }
    }
    if ((p = route("POST", "/rooms/:id/emote"))) {
      const u = me();
      if (!memberOf(p!.id, u.id)) fail(403, "عضو اتاق نیستید.");
      rt.emote(p!.id, u.id);
      return done({ ok: true });
    }
    if ((p = route("POST", "/rooms/:id/chat"))) {
      const u = me();
      const room = roomById(p!.id);
      const m = memberOf(room.id, u.id);
      if (!m || m.status !== "active") fail(403, "عضو اتاق نیستید.");
      if (m!.mutedUntil && new Date(m!.mutedUntil).getTime() > now()) fail(403, "شما موقتاً در این اتاق بی‌صدا شده‌اید.");
      const text = String(b.body ?? "").trim();
      if (!text) fail(400, "پیام خالی است.");
      return done(rt.chat(room.id, u.id, u.displayName, text.slice(0, 500)));
    }
    if ((p = route("POST", "/rooms/:id/timer"))) {
      const u = me();
      const room = roomById(p!.id);
      requireManager(room.id, u.id);
      const at = now();
      const t = room.timer;
      const action = String(b.action ?? "");
      const durationSec = b.durationSec ? Math.max(60, Math.min(4 * 3600, Number(b.durationSec))) : undefined;
      if (action === "start") room.timer = { status: "running", durationSec: durationSec ?? t.durationSec, startedAtMs: at, elapsedBeforeMs: 0 };
      else if (action === "pause" && t.status === "running") room.timer = { ...t, status: "paused", elapsedBeforeMs: t.elapsedBeforeMs + (at - t.startedAtMs) };
      else if (action === "resume" && t.status === "paused") room.timer = { ...t, status: "running", startedAtMs: at };
      else if (action === "reset") room.timer = { status: "idle", durationSec: durationSec ?? t.durationSec, startedAtMs: 0, elapsedBeforeMs: 0 };
      else fail(409, "وضعیت تایمر این عملیات را اجازه نمی‌دهد.");
      rt.timer(room.id);
      return done({ timer: room.timer });
    }
    if ((p = route("GET", "/rooms/:id/messages"))) {
      const u = me();
      if (!memberOf(p!.id, u.id)) fail(403, "دسترسی ندارید.");
      const items = st.messages
        .filter((m) => m.roomId === p!.id)
        .slice(-60)
        .map((m) => ({ ...m, name: st.users[m.userId]?.displayName ?? "کاربر", at: new Date(m.createdAt).getTime() }));
      return done({ items });
    }
    if ((p = route("POST", "/rooms/:id/invite"))) {
      const u = me();
      const room = roomById(p!.id);
      if (!memberOf(room.id, u.id)) fail(403, "عضو اتاق نیستید.");
      if (!areFriends(u.id, b.userId)) fail(403, "فقط دوستان را می‌توانید دعوت کنید.");
      if (isBlockedEitherWay(u.id, b.userId)) fail(403, "دعوت ممکن نیست.");
      st.invitations = st.invitations.filter((i) => !(i.kind === "room" && i.targetId === room.id && i.toUserId === b.userId));
      st.invitations.push({ id: uid(), kind: "room", targetId: room.id, fromUserId: u.id, toUserId: b.userId, status: "pending", createdAt: iso(now()) });
      notify(b.userId, "invite", `دعوت به اتاق «${room.name}»`, `از طرف ${u.displayName}`, "/friends");
      return done({ ok: true });
    }

    const moderation = route("POST", "/rooms/:id/members/:userId/:action");
    if (moderation) {
      const u = me();
      const roomId = moderation.id;
      const targetId = moderation.userId;
      const action = moderation.action;
      if (!["kick", "ban", "mute", "unmute", "unban", "promote", "demote"].includes(action)) fail(404, "مسیر پیدا نشد.");
      roomById(roomId);
      const actor = requireManager(roomId, u.id, action === "promote" || action === "demote");
      const target = memberOf(roomId, targetId);
      if (!target) fail(404, "عضو پیدا نشد.");
      if (targetId === u.id) fail(400, "روی خودتان قابل اجرا نیست.");
      if (target!.role === "owner" || (actor.role === "moderator" && target!.role === "moderator")) fail(403, "اجازه این کار روی این عضو را ندارید.");
      if (action === "kick") rt.kick(roomId, targetId, "kicked");
      if (action === "ban") {
        target!.status = "banned";
        rt.kick(roomId, targetId, "banned");
      }
      if (action === "unban") target!.status = "active";
      if (action === "mute") target!.mutedUntil = iso(now() + 10 * 60_000);
      if (action === "unmute") target!.mutedUntil = null;
      if (action === "promote" || action === "demote") {
        target!.role = action === "promote" ? "moderator" : "member";
        rt.updateRole(roomId, targetId, target!.role);
      }
      return done({ ok: true });
    }

    /* ── demo helpers ── */
    if (route("POST", "/demo/logout-reset")) {
      st.session = null;
      return done({ ok: true });
    }

    fail(404, "مسیر پیدا نشد.");
  } finally {
    // persist after every request (mutations and presence bumps alike)
    save();
  }
}

/** Exported for components that need the shared list of environments. */
export const environments = ENV_IDS;
export type { EnvId };
