import { NextResponse, type NextRequest } from "next/server";
import { checkAuth } from "@/lib/auth";
import { creators, messages } from "@/lib/store/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The creator's inbox. Signed by the wallet that owns the handle. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ handle: string }> }) {
  const { handle } = await ctx.params;
  const c = await creators.get(handle);
  if (!c) return NextResponse.json({ error: "No such inbox" }, { status: 404 });
  const wallet = await checkAuth(req, "read-inbox", handle);
  if (!wallet || wallet.toLowerCase() !== c.wallet.toLowerCase()) {
    return NextResponse.json({ error: "Only the owner can open this inbox" }, { status: 401 });
  }
  const rows = await messages.listInbox(handle);
  return NextResponse.json({
    creator: c,
    messages: rows.map((m) => ({
      id: m.id,
      body: m.body,
      replyTo: m.replyTo,
      senderWallet: m.senderWallet,
      agentId: m.agentId,
      human: m.nullifierHash.slice(0, 8),
      priceUnits: m.priceUnits,
      createdAt: m.createdAt,
      status: m.status,
      paymentTx: m.paymentTx,
      settleTx: m.settleTx,
    })),
  });
}
