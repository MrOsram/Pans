import { randomUUID } from "node:crypto";
import { userFromRequest, assertSameOrigin, rateLimit, clientIp } from "@/lib/server/core";
import { connect, disconnect, type Conn } from "@/lib/server/hub";
import { streamContext } from "@/lib/server/modules/rooms";
import { isEnvId } from "@/lib/shared/world";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Authenticated Server-Sent Events stream for a study room. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  assertSameOrigin(req);
  const { id } = await ctx.params;
  const user = await userFromRequest(req);
  if (!user) return Response.json({ error: "وارد حساب خود شوید." }, { status: 401 });
  try {
    rateLimit(`stream:${user.id}:${clientIp(req)}`, 40, 60_000);
  } catch {
    return Response.json({ error: "تعداد اتصال‌ها زیاد است." }, { status: 429 });
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "شناسه نامعتبر است." }, { status: 400 });
  const sc = await streamContext(id, user.id);
  if (!sc || !isEnvId(sc.room.environment)) return Response.json({ error: "دسترسی به این اتاق ندارید." }, { status: 403 });

  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const write = (s: string) => {
        if (closed) return;
        try {
          controller.enqueue(enc.encode(s));
        } catch {
          closed = true;
        }
      };
      const conn: Conn = {
        id: randomUUID(),
        userId: user.id,
        blocked: sc.blocked,
        send: (event, data) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        close: () => {
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch {}
        },
      };
      const ping = setInterval(() => write(": ping\n\n"), 15_000);
      cleanup = () => {
        clearInterval(ping);
        closed = true;
        disconnect(id, user.id, conn);
      };
      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      });
      write("retry: 2000\n\n");
      await connect({
        roomId: id,
        env: sc.room.environment as never,
        user: { id: user.id, name: user.displayName, role: sc.member.role },
        avatar: sc.avatar,
        blocked: sc.blocked,
        conn,
        initExtra: {
          room: { id: sc.room.id, name: sc.room.name, code: sc.member.role === "member" && sc.room.visibility === "private" ? undefined : sc.room.code, visibility: sc.room.visibility, ownerId: sc.room.ownerId },
          role: sc.member.role,
          timer: sc.room.timer,
          messages: sc.messages,
          members: sc.members.filter((m) => m.status === "active"),
        },
      });
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
