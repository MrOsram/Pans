import { dispatch } from "@/lib/server/router";
import { register as account } from "@/lib/server/modules/account";
import { register as focus } from "@/lib/server/modules/focus";
import { register as learning } from "@/lib/server/modules/learning";
import { register as social } from "@/lib/server/modules/social";
import { register as roomsModule } from "@/lib/server/modules/rooms";
import { register as stats } from "@/lib/server/modules/stats";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const g = globalThis as typeof globalThis & { __lalamozRoutes?: boolean };
if (!g.__lalamozRoutes) {
  g.__lalamozRoutes = true;
  [account, focus, learning, social, roomsModule, stats].forEach((r) => r());
}

type Ctx = { params: Promise<{ path: string[] }> };
const handle = async (req: Request, ctx: Ctx) => dispatch(req, (await ctx.params).path);

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
