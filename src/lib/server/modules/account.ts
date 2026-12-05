import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  audioPresets, auditLogs, authSessions, avatars, inventory, notifications, preferences, profiles, reports,
  transactions, userAchievements, users,
} from "@/db/schema";
import {
  ACHIEVEMENTS, CATALOG, DEFAULT_AVATAR, DEFAULT_PREFS, itemKeysOf, levelFromXp, xpForLevel,
  type AvatarConfig, type UserPrefs,
} from "@/lib/shared/catalog";
import {
  audit, createSession, destroySession, fail, hashPassword, readCookie, rateLimit, COOKIE, sessionCookie, verifyPassword,
} from "../core";
import { dueCount, ownedItemKeys, purchaseItem } from "../economy";
import * as hub from "../hub";
import { route, uuidSchema } from "../router";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "رنگ نامعتبر است.");
const credentials = z.object({
  username: z.string().trim().regex(/^[a-zA-Z0-9_]{3,24}$/, "نام کاربری باید ۳ تا ۲۴ نویسه انگلیسی، عدد یا _ باشد."),
  password: z.string().min(8, "گذرواژه حداقل ۸ نویسه باشد.").max(72, "گذرواژه بیش از حد طولانی است."),
});

const DUMMY_HASH = "scrypt$00000000000000000000000000000000$" + "00".repeat(64);

function levelInfo(xp: number) {
  const level = levelFromXp(xp);
  return { level, levelStartXp: xpForLevel(level), nextLevelXp: xpForLevel(level + 1) };
}

async function loadPrefs(userId: string): Promise<UserPrefs> {
  const [p] = await db.select().from(preferences).where(eq(preferences.userId, userId));
  const d = (p?.data ?? {}) as Partial<UserPrefs>;
  return { ...DEFAULT_PREFS, ...d, srs: { ...DEFAULT_PREFS.srs, ...(d.srs ?? {}) }, pomodoro: { ...DEFAULT_PREFS.pomodoro, ...(d.pomodoro ?? {}) }, lastMix: { ...DEFAULT_PREFS.lastMix, ...(d.lastMix ?? {}) } };
}

export function register() {
  route("POST", "/auth/register", async (c) => {
    rateLimit(`reg:${c.ip}`, 6, 10 * 60_000);
    const b = await c.body(credentials.extend({ displayName: z.string().trim().min(1, "نام نمایشی لازم است.").max(40) }));
    const [n] = await db.select({ n: count() }).from(users);
    const hash = await hashPassword(b.password);
    const [u] = await db
      .insert(users)
      .values({ username: b.username, displayName: b.displayName, passwordHash: hash, role: Number(n.n) === 0 ? "admin" : "user" })
      .returning({ id: users.id });
    await db.insert(profiles).values({ userId: u.id });
    await db.insert(preferences).values({ userId: u.id, data: {} });
    await db.insert(avatars).values({ userId: u.id, config: DEFAULT_AVATAR });
    const token = await createSession(u.id, c.req.headers.get("user-agent"));
    c.setCookies.push(sessionCookie(c.req, token));
    await audit(u.id, "auth.register", null, c.req);
    return { ok: true };
  }, { auth: false, limit: [10, 60_000] });

  route("POST", "/auth/login", async (c) => {
    const b = await c.body(credentials.pick({ username: true }).extend({ password: z.string().min(1).max(72) }));
    rateLimit(`login:${c.ip}`, 12, 5 * 60_000);
    rateLimit(`login-u:${b.username.toLowerCase()}`, 8, 5 * 60_000);
    const [u] = await db.select().from(users).where(sql`lower(${users.username}) = ${b.username.toLowerCase()}`);
    const ok = await verifyPassword(b.password, u?.passwordHash ?? DUMMY_HASH);
    if (!u || !ok) {
      await audit(u?.id ?? null, "auth.login_failed", { username: b.username.slice(0, 24) }, c.req);
      return fail(401, "نام کاربری یا گذرواژه نادرست است.");
    }
    const token = await createSession(u.id, c.req.headers.get("user-agent"));
    c.setCookies.push(sessionCookie(c.req, token));
    await audit(u.id, "auth.login", null, c.req);
    return { ok: true };
  }, { auth: false, limit: [30, 60_000] });

  route("POST", "/auth/logout", async (c) => {
    const t = readCookie(c.req, COOKIE);
    if (t) await destroySession(t);
    c.setCookies.push(sessionCookie(c.req, null));
    return { ok: true };
  }, { auth: false });

  route("POST", "/auth/password", async (c) => {
    const b = await c.body(z.object({ current: z.string().min(1).max(72), next: credentials.shape.password }));
    const [u] = await db.select().from(users).where(eq(users.id, c.user.id));
    if (!(await verifyPassword(b.current, u.passwordHash))) return fail(403, "گذرواژه فعلی نادرست است.");
    await db.update(users).set({ passwordHash: await hashPassword(b.next) }).where(eq(users.id, u.id));
    // revoke every other session
    const cur = readCookie(c.req, COOKIE);
    await db.delete(authSessions).where(eq(authSessions.userId, u.id));
    const token = await createSession(u.id, c.req.headers.get("user-agent"));
    void cur;
    c.setCookies.push(sessionCookie(c.req, token));
    await audit(u.id, "auth.password_change", null, c.req);
    return { ok: true };
  }, { limit: [5, 60_000] });

  route("GET", "/me", async (c) => {
    const [row] = await db.select({ lastSeenAt: users.lastSeenAt, createdAt: users.createdAt }).from(users).where(eq(users.id, c.user.id));
    const [prof] = await db.select().from(profiles).where(eq(profiles.userId, c.user.id));
    const [av] = await db.select().from(avatars).where(eq(avatars.userId, c.user.id));
    const [unread] = await db.select({ n: count() }).from(notifications).where(and(eq(notifications.userId, c.user.id), isNull(notifications.readAt)));
    return {
      user: { ...c.user, ...levelInfo(c.user.xp), createdAt: row?.createdAt },
      profile: prof,
      avatar: (av?.config ?? DEFAULT_AVATAR) as AvatarConfig,
      prefs: await loadPrefs(c.user.id),
      unread: Number(unread.n),
      dueCards: await dueCount(c.user.id),
      serverNow: Date.now(),
    };
  });

  route("POST", "/presence", async (c) => {
    await db.update(users).set({ lastSeenAt: new Date() }).where(eq(users.id, c.user.id));
    return { ok: true, serverNow: Date.now() };
  }, { limit: [30, 60_000] });

  route("PATCH", "/profile", async (c) => {
    const b = await c.body(z.object({
      displayName: z.string().trim().min(1).max(40).optional(),
      bio: z.string().trim().max(200).optional(),
      isPrivate: z.boolean().optional(),
      showOnline: z.boolean().optional(),
      allowFriendRequests: z.boolean().optional(),
    }));
    if (b.displayName) await db.update(users).set({ displayName: b.displayName }).where(eq(users.id, c.user.id));
    const { displayName, ...rest } = b;
    void displayName;
    if (Object.keys(rest).length) await db.update(profiles).set(rest).where(eq(profiles.userId, c.user.id));
    return { ok: true };
  });

  const prefsSchema = z.object({
    quality: z.enum(["auto", "low", "medium", "high"]),
    timeOfDay: z.number().min(0).max(24).nullable(),
    lightIntensity: z.number().min(0.4).max(1.6),
    effects: z.number().min(0).max(1),
    ambientAnimation: z.boolean(),
    cameraSensitivity: z.number().min(0.4).max(2),
    invertY: z.boolean(),
    srs: z.object({
      startEase: z.number().min(1.3).max(3.5),
      easyBonus: z.number().min(1.1).max(2),
      hardFactor: z.number().min(1).max(1.5),
      maxIntervalDays: z.number().int().min(7).max(1000),
      firstIntervals: z.tuple([z.number().min(0.1).max(30), z.number().min(0.5).max(60)]),
    }),
    pomodoro: z.object({ focus: z.number().int().min(1).max(180), short: z.number().int().min(1).max(60), long: z.number().int().min(1).max(90), cycles: z.number().int().min(2).max(8) }),
    lastMix: z.object({ ambience: z.string().max(16), ambienceVolume: z.number().min(0).max(1), music: z.string().max(16), musicVolume: z.number().min(0).max(1) }),
  });
  route("PUT", "/preferences", async (c) => {
    const patch = await c.body(prefsSchema.partial());
    const cur = await loadPrefs(c.user.id);
    const next = { ...cur, ...patch };
    await db.insert(preferences).values({ userId: c.user.id, data: next }).onConflictDoUpdate({ target: preferences.userId, set: { data: next } });
    return { prefs: next };
  });

  route("GET", "/audio-presets", async (c) => ({
    presets: await db.select().from(audioPresets).where(eq(audioPresets.userId, c.user.id)).orderBy(audioPresets.name),
  }));
  route("POST", "/audio-presets", async (c) => {
    const b = await c.body(z.object({
      name: z.string().trim().min(1).max(40),
      mix: z.object({ ambience: z.string().max(16), ambienceVolume: z.number().min(0).max(1), music: z.string().max(16), musicVolume: z.number().min(0).max(1) }),
    }));
    const [n] = await db.select({ n: count() }).from(audioPresets).where(eq(audioPresets.userId, c.user.id));
    if (Number(n.n) >= 20) return fail(400, "حداکثر ۲۰ پریست می‌توانید ذخیره کنید.");
    const [row] = await db.insert(audioPresets).values({ userId: c.user.id, ...b }).returning();
    return { preset: row };
  });
  route("DELETE", "/audio-presets/:id", async (c) => {
    await db.delete(audioPresets).where(and(eq(audioPresets.id, uuidSchema.parse(c.params.id)), eq(audioPresets.userId, c.user.id)));
    return { ok: true };
  });

  route("GET", "/notifications", async (c) => ({
    items: await db.select().from(notifications).where(eq(notifications.userId, c.user.id)).orderBy(desc(notifications.createdAt)).limit(40),
  }));
  route("POST", "/notifications/read", async (c) => {
    const b = await c.body(z.object({ ids: z.array(z.string().uuid()).max(100).optional() }));
    const where = b.ids?.length ? and(eq(notifications.userId, c.user.id), inArray(notifications.id, b.ids)) : eq(notifications.userId, c.user.id);
    await db.update(notifications).set({ readAt: new Date() }).where(and(where, isNull(notifications.readAt)));
    return { ok: true };
  });

  /* avatar + inventory + shop */
  route("GET", "/avatar", async (c) => {
    const [av] = await db.select().from(avatars).where(eq(avatars.userId, c.user.id));
    return { avatar: (av?.config ?? DEFAULT_AVATAR) as AvatarConfig };
  });
  route("PUT", "/avatar", async (c) => {
    const b = await c.body(z.object({
      skin: hex, hairColor: hex, topColor: hex, bottomColor: hex, accentColor: hex,
      hair: z.string().max(16), top: z.string().max(16), bottom: z.string().max(16), accessory: z.string().max(16),
    }));
    const owned = await ownedItemKeys(c.user.id);
    for (const k of itemKeysOf(b)) {
      if (!CATALOG.some((i) => i.key === k)) return fail(400, "آیتم نامعتبر است.");
      if (!owned.has(k)) return fail(403, "این آیتم را هنوز ندارید.");
    }
    await db.insert(avatars).values({ userId: c.user.id, config: b }).onConflictDoUpdate({ target: avatars.userId, set: { config: b, updatedAt: new Date() } });
    hub.updateAvatar(c.user.id, b);
    return { avatar: b };
  });
  route("GET", "/shop", async (c) => {
    const owned = await ownedItemKeys(c.user.id);
    const level = levelFromXp(c.user.xp);
    return { coins: c.user.coins, level, items: CATALOG.map((i) => ({ ...i, owned: owned.has(i.key), locked: level < i.unlockLevel })) };
  });
  route("POST", "/shop/buy", async (c) => {
    const b = await c.body(z.object({ key: z.string().max(32) }));
    await purchaseItem(c.user.id, b.key);
    await audit(c.user.id, "shop.buy", { key: b.key }, c.req);
    return { ok: true };
  }, { limit: [20, 60_000] });
  route("GET", "/transactions", async (c) => ({
    items: await db.select().from(transactions).where(eq(transactions.userId, c.user.id)).orderBy(desc(transactions.createdAt)).limit(50),
  }));
  void inventory;

  route("GET", "/achievements", async (c) => {
    const rows = await db.select().from(userAchievements).where(eq(userAchievements.userId, c.user.id));
    const m = new Map(rows.map((r) => [r.key, r.unlockedAt]));
    return { items: ACHIEVEMENTS.map((a) => ({ ...a, unlockedAt: m.get(a.key) ?? null })) };
  });

  /* admin moderation */
  route("GET", "/admin/reports", async () => {
    const rows = await db.execute(sql`
      select r.id, r.reason, r.status, r.resolution, r.created_at as "createdAt", r.room_id as "roomId",
             a.username as "reporter", b.username as "target", b.id as "targetId"
      from reports r join users a on a.id = r.reporter_id join users b on b.id = r.target_user_id
      order by (r.status = 'open') desc, r.created_at desc limit 100`);
    return { items: rows.rows };
  }, { admin: true });
  route("POST", "/admin/reports/:id/resolve", async (c) => {
    const b = await c.body(z.object({ resolution: z.string().trim().max(300) }));
    await db.update(reports).set({ status: "resolved", resolution: b.resolution }).where(eq(reports.id, uuidSchema.parse(c.params.id)));
    await audit(c.user.id, "admin.report_resolve", { id: c.params.id }, c.req);
    return { ok: true };
  }, { admin: true });
  void auditLogs;
}
