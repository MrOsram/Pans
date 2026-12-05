import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, authSessions, notifications, users } from "@/db/schema";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export const fail = (status: number, message: string): never => {
  throw new HttpError(status, message);
};

/* ───────── password hashing (scrypt, per-user salt) ───────── */
export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  const hash = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}
export async function verifyPassword(pw: string, stored: string) {
  const [alg, saltHex, hashHex] = stored.split("$");
  if (alg !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(pw, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(expected, actual);
}

/* ───────── sessions ───────── */
export const COOKIE = "lm_session";
const SESSION_DAYS = 30;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function createSession(userId: string, userAgent: string | null) {
  const token = randomBytes(32).toString("base64url");
  await db.insert(authSessions).values({
    userId,
    tokenHash: sha(token),
    expiresAt: new Date(Date.now() + SESSION_DAYS * 86400_000),
    userAgent: userAgent?.slice(0, 200) ?? null,
  });
  return token;
}
export async function destroySession(token: string) {
  await db.delete(authSessions).where(eq(authSessions.tokenHash, sha(token)));
}
export function readCookie(req: Request, name: string) {
  const raw = req.headers.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
export function sessionCookie(req: Request, token: string | null) {
  const secure = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")) === "https";
  const base = `${COOKIE}=${token ?? ""}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
  return token ? `${base}; Max-Age=${SESSION_DAYS * 86400}` : `${base}; Max-Age=0`;
}

export type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: string;
  xp: number;
  coins: number;
  streak: number;
  bestStreak: number;
};

export async function userFromRequest(req: Request): Promise<AuthUser | null> {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      role: users.role,
      xp: users.xp,
      coins: users.coins,
      streak: users.streak,
      bestStreak: users.bestStreak,
    })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(and(eq(authSessions.tokenHash, sha(token)), gt(authSessions.expiresAt, new Date())))
    .limit(1);
  return rows[0] ?? null;
}

/* ───────── CSRF: same-origin check for state-changing requests ───────── */
export function assertSameOrigin(req: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  const origin = req.headers.get("origin");
  if (origin) {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    let oh = "";
    try {
      oh = new URL(origin).host;
    } catch {
      fail(403, "درخواست نامعتبر است.");
    }
    if (host && oh !== host) fail(403, "درخواست از مبدأ نامعتبر ارسال شده است.");
  } else if (req.headers.get("sec-fetch-site") === "cross-site") {
    fail(403, "درخواست نامعتبر است.");
  }
}

/* ───────── rate limiting (sliding window, per process) ───────── */
const buckets = new Map<string, number[]>();
let lastSweep = Date.now();
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  if (now - lastSweep > 60_000) {
    lastSweep = now;
    for (const [k, v] of buckets) if (!v.length || now - v[v.length - 1] > 10 * 60_000) buckets.delete(k);
  }
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= max) {
    buckets.set(key, arr);
    fail(429, "تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.");
  }
  arr.push(now);
  buckets.set(key, arr);
}
export function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
}

/* ───────── audit + notifications ───────── */
export async function audit(userId: string | null, action: string, detail: unknown, req?: Request) {
  try {
    await db.insert(auditLogs).values({ userId, action, detail: detail ?? null, ip: req ? clientIp(req) : null });
  } catch {
    /* auditing must never break a request */
  }
}
export async function notify(userId: string, kind: string, title: string, body = "", link: string | null = null) {
  await db.insert(notifications).values({ userId, kind, title: title.slice(0, 120), body: body.slice(0, 300), link });
}

/* ───────── time helpers (client sends its UTC offset in minutes east) ───────── */
export function parseTz(req: Request) {
  const n = Number(req.headers.get("x-tz") ?? 0);
  return Number.isFinite(n) ? Math.max(-840, Math.min(840, Math.round(n))) : 0;
}
export const dayKey = (ms: number, tz: number) => new Date(ms + tz * 60_000).toISOString().slice(0, 10);
export function startOfLocalDay(ms: number, tz: number) {
  const k = dayKey(ms, tz);
  return Date.parse(`${k}T00:00:00.000Z`) - tz * 60_000;
}
/** Start of the Persian week (Saturday) in the user's local time. */
export function startOfLocalWeek(ms: number, tz: number) {
  const day = startOfLocalDay(ms, tz);
  const dow = new Date(day + tz * 60_000).getUTCDay(); // 0 Sun … 6 Sat
  const sinceSat = (dow + 1) % 7;
  return day - sinceSat * 86400_000;
}
