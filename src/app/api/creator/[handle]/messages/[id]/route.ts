import { NextResponse, type NextRequest } from "next/server";
import { checkAuth } from "@/lib/auth";
import { creators, messages } from "@/lib/store/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Mark a message read: the agent then pays the fee out to the creator. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ handle: string; id: string }> }) {
  const { handle, id } = await ctx.params;
  const c = await creators.get(handle);
  const wallet = await checkAuth(req, "read-inbox", handle);
  if (!c || !wallet || wallet.toLowerCase() !== c.wallet.toLowerCase()) {
    return NextResponse.json({ error: "Only the owner can do this" }, { status: 401 });
  }
  const m = await messages.get(id);
  if (!m || m.handle !== handle) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (m.status !== "delivered") return NextResponse.json({ ok: true, status: m.status });
  const next = await messages.update(id, { status: "read", readAt: Date.now() });
  return NextResponse.json({ ok: true, status: next?.status });
}
