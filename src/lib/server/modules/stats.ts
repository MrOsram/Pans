import { and, count, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { flashcards, goals, reviews, studySessions, subjects, topics } from "@/db/schema";
import { REWARD_RULES } from "@/lib/shared/catalog";
import { dayKey, startOfLocalDay, startOfLocalWeek } from "../core";
import { route } from "../router";

/**
 * Metric definitions (also shown in the UI):
 *  - Focus time        = Σ measured focus seconds of finished FOCUS sessions (pauses excluded, breaks excluded),
 *                        bucketed by the local day in which the session ended.
 *  - Completed session = focus session with status "completed" (reached its planned time).
 *  - Avg duration      = mean measured seconds of finished focus sessions ≥ 1 minute.
 *  - Consistency       = active days / 28, active day = ≥ 10 min focus (same threshold as streaks).
 *  - Goal completion   = completed goals / goals that are completed or already expired (last 90 days).
 *  - Review activity   = number of flashcard reviews per day; retention = ratings ≥ "good" / all reviews.
 *  - Learning progress = mature cards (interval ≥ 21 days) / all cards.
 */
export function register() {
  route("GET", "/stats", async (c) => {
    const tz = c.tz;
    const now = Date.now();
    const todayStart = startOfLocalDay(now, tz);
    const weekStart = startOfLocalWeek(now, tz);
    const since = todayStart - 190 * 86400_000;
    const rows = await db.select({
      endedAt: studySessions.endedAt, s: studySessions.focusSeconds, status: studySessions.status,
      subjectId: studySessions.subjectId, topicId: studySessions.topicId,
    }).from(studySessions)
      .where(and(eq(studySessions.userId, c.user.id), eq(studySessions.kind, "focus"), inArray(studySessions.status, ["completed", "stopped"]), gte(studySessions.endedAt, new Date(since))))
      .orderBy(desc(studySessions.endedAt)).limit(6000);

    const byDay = new Map<string, number>();
    let today = 0, week = 0, month = 0;
    const monthKey = dayKey(now, tz).slice(0, 7);
    for (const r of rows) {
      const t = r.endedAt!.getTime();
      const k = dayKey(t, tz);
      byDay.set(k, (byDay.get(k) ?? 0) + r.s);
      if (t >= todayStart) today += r.s;
      if (t >= weekStart) week += r.s;
      if (k.startsWith(monthKey)) month += r.s;
    }
    const daily = Array.from({ length: 30 }, (_, i) => {
      const k = dayKey(todayStart + tz * 60_000 - (29 - i) * 86400_000 + 1, tz);
      return { date: k, minutes: Math.round((byDay.get(k) ?? 0) / 60) };
    });
    const weekly = Array.from({ length: 8 }, (_, i) => {
      const ws = weekStart - (7 - i) * 7 * 86400_000;
      const we = ws + 7 * 86400_000;
      const s = rows.filter((r) => r.endedAt!.getTime() >= ws && r.endedAt!.getTime() < we).reduce((a, r) => a + r.s, 0);
      return { date: dayKey(ws + tz * 60_000 + 1, tz), minutes: Math.round(s / 60) };
    });
    const monthly = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now + tz * 60_000);
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() - (5 - i));
      const key = d.toISOString().slice(0, 7);
      const s = rows.filter((r) => dayKey(r.endedAt!.getTime(), tz).startsWith(key)).reduce((a, r) => a + r.s, 0);
      return { date: key + "-01", minutes: Math.round(s / 60) };
    });

    const finished = rows.filter((r) => r.s >= 60);
    const completed = rows.filter((r) => r.status === "completed").length;
    const avg = finished.length ? Math.round(finished.reduce((a, r) => a + r.s, 0) / finished.length / 60) : 0;
    const activeDays = daily.slice(2).filter((d) => d.minutes * 60 >= REWARD_RULES.streakMinSeconds).length;

    const recent = rows.filter((r) => r.endedAt!.getTime() >= todayStart - 29 * 86400_000);
    const subs = await db.select({ id: subjects.id, name: subjects.name, color: subjects.color }).from(subjects).where(eq(subjects.userId, c.user.id));
    const tops = await db.select({ id: topics.id, name: topics.name, subjectId: topics.subjectId }).from(topics).where(eq(topics.userId, c.user.id));
    const subjectDist = new Map<string, number>();
    const topicDist = new Map<string, number>();
    for (const r of recent) {
      subjectDist.set(r.subjectId ?? "none", (subjectDist.get(r.subjectId ?? "none") ?? 0) + r.s);
      if (r.topicId) topicDist.set(r.topicId, (topicDist.get(r.topicId) ?? 0) + r.s);
    }

    const g90 = new Date(now - 90 * 86400_000);
    const gl = await db.select({ done: goals.completedAt, ends: goals.endsAt }).from(goals).where(and(eq(goals.userId, c.user.id), gte(goals.createdAt, g90)));
    const goalBase = gl.filter((g) => g.done || g.ends.getTime() < now);
    const goalDone = goalBase.filter((g) => g.done).length;

    const rv = await db.select({ at: reviews.createdAt, rating: reviews.rating }).from(reviews).where(and(eq(reviews.userId, c.user.id), gte(reviews.createdAt, new Date(todayStart - 13 * 86400_000))));
    const reviewDaily = Array.from({ length: 14 }, (_, i) => {
      const k = dayKey(todayStart + tz * 60_000 - (13 - i) * 86400_000 + 1, tz);
      return { date: k, count: rv.filter((r) => dayKey(r.at.getTime(), tz) === k).length };
    });
    const [cardTot] = await db.select({ n: count() }).from(flashcards).where(eq(flashcards.userId, c.user.id));
    const [mature] = await db.select({ n: count() }).from(flashcards).where(and(eq(flashcards.userId, c.user.id), gte(flashcards.intervalDays, 21)));
    const [fresh] = await db.select({ n: count() }).from(flashcards).where(and(eq(flashcards.userId, c.user.id), eq(flashcards.reps, 0)));
    const [due] = await db.select({ n: count() }).from(flashcards).where(and(eq(flashcards.userId, c.user.id), sql`${flashcards.dueAt} <= now()`));
    void lt;
    const total = Number(cardTot.n);
    return {
      focus: { todaySeconds: today, weekSeconds: week, monthSeconds: month },
      daily, weekly, monthly,
      sessions: { completed, finished: finished.length, avgMinutes: avg },
      consistency: { activeDays, window: 28, ratio: activeDays / 28 },
      subjects: [...subjectDist].map(([id, s]) => {
        const sub = subs.find((x) => x.id === id);
        return { id, name: sub?.name ?? "بدون موضوع", color: sub?.color ?? "#5a6b86", minutes: Math.round(s / 60) };
      }).sort((a, b) => b.minutes - a.minutes),
      topics: [...topicDist].map(([id, s]) => {
        const t = tops.find((x) => x.id === id);
        return { id, name: t?.name ?? "—", minutes: Math.round(s / 60) };
      }).sort((a, b) => b.minutes - a.minutes).slice(0, 8),
      goals: { completed: goalDone, total: goalBase.length, ratio: goalBase.length ? goalDone / goalBase.length : null },
      reviews: {
        daily: reviewDaily, last14: rv.length,
        retention: rv.length ? rv.filter((r) => r.rating >= 3).length / rv.length : null,
      },
      learning: { cards: total, mature: Number(mature.n), fresh: Number(fresh.n), due: Number(due.n), ratio: total ? Number(mature.n) / total : null },
    };
  });
}
