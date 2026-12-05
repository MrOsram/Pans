import { z } from "zod";
import {
  AuthUser,
  HttpError,
  assertSameOrigin,
  clientIp,
  fail,
  parseTz,
  rateLimit,
  userFromRequest,
} from "./core";

export interface Ctx {
  req: Request;
  params: Record<string, string>;
  query: URLSearchParams;
  user: AuthUser;
  tz: number;
  ip: string;
  setCookies: string[];
  body<T>(schema: z.ZodType<T>): Promise<T>;
}
export type PublicCtx = Omit<Ctx, "user"> & { user: AuthUser | null };

export interface RouteOpts {
  auth?: boolean;
  limit?: [number, number]; // max, windowMs
  admin?: boolean;
}
interface Route {
  method: string;
  parts: string[];
  opts: RouteOpts;
  handler: (ctx: never) => Promise<unknown>;
}
const routes: Route[] = [];

export function route(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, handler: (ctx: Ctx) => Promise<unknown>, opts?: RouteOpts): void;
export function route(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, handler: (ctx: PublicCtx) => Promise<unknown>, opts: RouteOpts & { auth: false }): void;
export function route(method: string, path: string, handler: (ctx: never) => Promise<unknown>, opts: RouteOpts = {}) {
  routes.push({ method, parts: path.split("/").filter(Boolean), opts, handler });
}

function match(parts: string[], segs: string[]) {
  if (parts.length !== segs.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith(":")) params[parts[i].slice(1)] = decodeURIComponent(segs[i]);
    else if (parts[i] !== segs[i]) return null;
  }
  return params;
}

export const uuidSchema = z.string().uuid();

export async function dispatch(req: Request, segs: string[]): Promise<Response> {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  try {
    let pathMatched = false;
    for (const r of routes) {
      const params = match(r.parts, segs);
      if (!params) continue;
      pathMatched = true;
      if (r.method !== req.method) continue;
      assertSameOrigin(req);
      const ip = clientIp(req);
      const user = await userFromRequest(req);
      if (r.opts.auth !== false && !user) fail(401, "برای ادامه وارد حساب خود شوید.");
      if (r.opts.admin && user?.role !== "admin") fail(403, "دسترسی مجاز نیست.");
      const [max, win] = r.opts.limit ?? [180, 60_000];
      rateLimit(`${r.method}:${r.parts.join("/")}:${user?.id ?? ip}`, max, win);
      for (const p of Object.values(params)) {
        if (p.length > 80) fail(400, "پارامتر نامعتبر است.");
      }
      const setCookies: string[] = [];
      const ctx = {
        req,
        params,
        query: new URL(req.url).searchParams,
        user,
        tz: parseTz(req),
        ip,
        setCookies,
        async body<T>(schema: z.ZodType<T>) {
          let raw: unknown;
          try {
            raw = await req.json();
          } catch {
            fail(400, "بدنه درخواست باید JSON معتبر باشد.");
          }
          const parsed = schema.safeParse(raw);
          if (!parsed.success) fail(400, parsed.error.issues[0]?.message || "ورودی نامعتبر است.");
          return (parsed as { data: T }).data;
        },
      };
      const out = await (r.handler as (c: unknown) => Promise<unknown>)(ctx);
      const res = Response.json(out ?? { ok: true }, { headers });
      for (const c of setCookies) res.headers.append("Set-Cookie", c);
      return res;
    }
    if (pathMatched) throw new HttpError(405, "روش درخواست مجاز نیست.");
    throw new HttpError(404, "مسیر پیدا نشد.");
  } catch (e) {
    if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status, headers });
    const code = (e as { code?: string })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
    if (code === "23505") return Response.json({ error: "این مورد قبلاً ثبت شده است." }, { status: 409, headers });
    if (code === "23503") return Response.json({ error: "مورد مرتبط پیدا نشد." }, { status: 400, headers });
    if (code === "22P02") return Response.json({ error: "شناسه نامعتبر است." }, { status: 400, headers });
    console.error("[api]", req.method, segs.join("/"), e);
    return Response.json({ error: "خطای داخلی سرور." }, { status: 500, headers });
  }
}
