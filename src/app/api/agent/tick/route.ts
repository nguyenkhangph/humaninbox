import { NextResponse, type NextRequest } from "next/server";
import { agentTick } from "@/lib/altana";
import { settings } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * One pass of the HumanInbox agent. Called by Vercel Cron (Authorization:
 * Bearer $CRON_SECRET) or by hand during the demo. The long-running worker
 * (npm run agent) calls the same agentTick().
 */
async function run(req: NextRequest) {
  const secret = settings.tickSecret() ?? process.env.CRON_SECRET;
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? req.nextUrl.searchParams.get("secret");
  if (!secret || given !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await agentTick();
  return NextResponse.json(result);
}

export const GET = run;
export const POST = run;
