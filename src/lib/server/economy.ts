import { and, count, eq, gte, sql, sum } from "drizzle-orm";
import { db } from "@/db";
import {
  flashcards,
  friendships,
  goals,
  inventory,
  reviews,
  studySessions,
  transactions,
  userAchievements,
  users,
} from "@/db/schema";
import { ACHIEVEMENTS, CATALOG, REWARD_RULES, levelFromXp } from "@/lib/shared/catalog";
import { dayKey, fail, notify, startOfLocalDay } from "./core";

/**
 * All economy mutations go through `grant`. The unique index
 * (user_id, kind, ref_id) makes every reward idempotent: the same
 * session / review / goal / achievement can never pay twice.
 */
export async function grant(userId: string, kind: string, refId: string, coins: number, xp: number, note = "") {
  if (coins === 0 && xp === 0) return false;
  const granted = await db.transaction(async (tx) => {
    const ins = await tx
      .insert(transactions)
      .values({ userId, kind, refId, coins, xp, note })
      .onConflictDoNothing()
      .returning({ id: transactions.id });
    if (!ins.length) return false;
    await tx
      .update(users)
      .set({
        coins: sql`greatest(0, ${users.coins} + ${coins})`,
        xp: sql`greatest(0, ${users.xp} + ${xp})`,
      })
      .where(eq(users.id, userId));
    return true;
  });
  return granted;
}

async function todayTotals(userId: string, kind: string, tz: number) {
  const since = new Date(startOfLocalDay(Date.now(), tz));
  const [r] = await db
    .select({ xp: sum(transactions.xp), coins: sum(transactions.coins) })
    .from(transactions)
    .where(and(eq(transactions.userId, userId), eq(transactions.kind, kind), gte(transactions.createdAt, since)));
  return { xp: Number(r?.xp ?? 0), coins: Number(r?.coins ?? 0) };
}

export async function levelCheck(userId: string, before: number) {
  const [u] = await db.select({ xp: users.xp }).from(users).where(eq(users.id, userId));
  if (!u) return;
  const lv = levelFromXp(u.xp);
  if (lv > levelFromXp(before)) await notify(userId, "level", `به سطح ${lv} رسیدید`, "گزینه‌ها و محیط‌های جدیدی ممکن است باز شده باشند.", "/inventory");
}

export interface FocusReward {
  xp: number;
  coins: number;
  reason: string | null;
}

/** Compute & grant reward for a finished focus session, from MEASURED seconds only. */
export async function rewardFocusSession(userId: string, sessionId: string, focusSeconds: number, tz: number): Promise<FocusReward> {
  const R = REWARD_RULES;
  if (focusSeconds < R.minRewardSeconds) return { xp: 0, coins: 0, reason: "جلسه‌های کوتاه‌تر از ۵ دقیقه پاداش ندارند." };
  const [before] = await db.select({ xp: users.xp }).from(users).where(eq(users.id, userId));
  const credited = Math.min(focusSeconds, R.maxRewardSecondsPerSession);
  const minutes = Math.floor(credited / 60);
  const today = await todayTotals(userId, "focus", tz);
  const xp = Math.max(0, Math.min(minutes * R.xpPerMinute, R.dailyFocusXpCap - today.xp));
  const coins = Math.max(0, Math.min(Math.floor(minutes / 5) * R.coinsPerFiveMinutes, R.dailyFocusCoinCap - today.coins));
  let reason: string | null = null;
  if (xp === 0 && coins === 0) reason = "سقف پاداش روزانه تکمیل شده است.";
  else if (xp < minutes * R.xpPerMinute) reason = "بخشی از پاداش به‌دلیل سقف روزانه اعمال نشد.";
  await grant(userId, "focus", sessionId, coins, xp, "جلسه تمرکز");
  await updateStreak(userId, tz);
  await levelCheck(userId, before?.xp ?? 0);
  await checkAchievements(userId);
  return { xp, coins, reason };
}

async function updateStreak(userId: string, tz: number) {
  const now = Date.now();
  const dayStart = new Date(startOfLocalDay(now, tz));
  const [t] = await db
    .select({ s: sum(studySessions.focusSeconds) })
    .from(studySessions)
    .where(and(eq(studySessions.userId, userId), eq(studySessions.kind, "focus"), gte(studySessions.endedAt, dayStart)));
  if (Number(t?.s ?? 0) < REWARD_RULES.streakMinSeconds) return;
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  const today = dayKey(now, tz);
  if (u.lastStreakDay === today) return;
  const yesterday = dayKey(now - 86400_000, tz);
  const streak = u.lastStreakDay === yesterday ? u.streak + 1 : 1;
  await db.update(users).set({ streak, bestStreak: Math.max(u.bestStreak, streak), lastStreakDay: today }).where(eq(users.id, userId));
}

export async function rewardReview(userId: string, reviewId: string, tz: number) {
  const today = await todayTotals(userId, "review", tz);
  const xp = Math.min(REWARD_RULES.reviewXp, REWARD_RULES.dailyReviewXpCap - today.xp);
  if (xp <= 0) return 0;
  const [before] = await db.select({ xp: users.xp }).from(users).where(eq(users.id, userId));
  await grant(userId, "review", reviewId, 0, xp, "مرور فلش‌کارت");
  await levelCheck(userId, before?.xp ?? 0);
  return xp;
}

export async function rewardGoal(userId: string, goalId: string) {
  const [before] = await db.select({ xp: users.xp }).from(users).where(eq(users.id, userId));
  const ok = await grant(userId, "goal", goalId, REWARD_RULES.goalCoins, REWARD_RULES.goalXp, "تکمیل هدف");
  if (ok) {
    await notify(userId, "goal", "هدف کامل شد 🎯", `+${REWARD_RULES.goalXp} امتیاز و +${REWARD_RULES.goalCoins} سکه`, "/learn");
    await levelCheck(userId, before?.xp ?? 0);
    await checkAchievements(userId);
  }
  return ok;
}

export async function checkAchievements(userId: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (!u) return;
  const [sess] = await db
    .select({ n: count(), s: sum(studySessions.focusSeconds) })
    .from(studySessions)
    .where(and(eq(studySessions.userId, userId), eq(studySessions.kind, "focus"), gte(studySessions.focusSeconds, REWARD_RULES.minRewardSeconds)));
  const [grp] = await db
    .select({ n: count() })
    .from(studySessions)
    .where(and(eq(studySessions.userId, userId), eq(studySessions.kind, "focus"), gte(studySessions.focusSeconds, REWARD_RULES.minRewardSeconds), sql`${studySessions.roomId} is not null`));
  const [rev] = await db.select({ n: count() }).from(reviews).where(eq(reviews.userId, userId));
  const [gl] = await db.select({ n: count() }).from(goals).where(and(eq(goals.userId, userId), sql`${goals.completedAt} is not null`));
  const [fr] = await db
    .select({ n: count() })
    .from(friendships)
    .where(and(eq(friendships.status, "accepted"), sql`(${friendships.requesterId} = ${userId} or ${friendships.addresseeId} = ${userId})`));
  const sessions = Number(sess?.n ?? 0);
  const focusSec = Number(sess?.s ?? 0);
  const checks: Record<string, boolean> = {
    first_session: sessions >= 1,
    sessions_10: sessions >= 10,
    sessions_50: sessions >= 50,
    focus_10h: focusSec >= 36000,
    focus_50h: focusSec >= 180000,
    streak_3: u.bestStreak >= 3,
    streak_7: u.bestStreak >= 7,
    streak_30: u.bestStreak >= 30,
    reviews_50: Number(rev?.n ?? 0) >= 50,
    reviews_500: Number(rev?.n ?? 0) >= 500,
    goal_first: Number(gl?.n ?? 0) >= 1,
    friend_first: Number(fr?.n ?? 0) >= 1,
    level_5: levelFromXp(u.xp) >= 5,
    group_session: Number(grp?.n ?? 0) >= 1,
  };
  for (const def of ACHIEVEMENTS) {
    if (!checks[def.key]) continue;
    const ins = await db.insert(userAchievements).values({ userId, key: def.key }).onConflictDoNothing().returning({ k: userAchievements.key });
    if (!ins.length) continue;
    await grant(userId, "achievement", def.key, def.coins, def.xp, def.title);
    await notify(userId, "achievement", `دستاورد: ${def.title}`, `+${def.coins} سکه`, "/achievements");
  }
}

export async function purchaseItem(userId: string, key: string) {
  const item = CATALOG.find((i) => i.key === key);
  if (!item) return fail(404, "آیتم پیدا نشد.");
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  if (levelFromXp(u.xp) < item.unlockLevel) return fail(403, `این آیتم از سطح ${item.unlockLevel} باز می‌شود.`);
  await db.transaction(async (tx) => {
    const owned = await tx.select().from(inventory).where(and(eq(inventory.userId, userId), eq(inventory.itemKey, key)));
    if (owned.length) return fail(409, "این آیتم را قبلاً دارید.");
    const upd = await tx
      .update(users)
      .set({ coins: sql`${users.coins} - ${item.price}` })
      .where(and(eq(users.id, userId), sql`${users.coins} >= ${item.price}`))
      .returning({ id: users.id });
    if (!upd.length) return fail(402, "سکه کافی ندارید.");
    await tx.insert(inventory).values({ userId, itemKey: key });
    await tx.insert(transactions).values({ userId, kind: "purchase", refId: key, coins: -item.price, note: item.name });
  });
}

export async function ownedItemKeys(userId: string) {
  const rows = await db.select({ k: inventory.itemKey }).from(inventory).where(eq(inventory.userId, userId));
  return new Set([...CATALOG.filter((i) => i.price === 0).map((i) => i.key), ...rows.map((r) => r.k)]);
}

export async function dueCount(userId: string) {
  const [r] = await db.select({ n: count() }).from(flashcards).where(and(eq(flashcards.userId, userId), sql`${flashcards.dueAt} <= now()`));
  return Number(r?.n ?? 0);
}
