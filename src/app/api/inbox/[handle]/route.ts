import { NextResponse } from "next/server";
import { creators } from "@/lib/store/repo";
import { chain, network, settings } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public profile for the link page. */
export async function GET(_req: Request, ctx: { params: Promise<{ handle: string }> }) {
  const { handle } = await ctx.params;
  const c = await creators.get(handle);
  if (!c) return NextResponse.json({ error: "No such inbox" }, { status: 404 });
  return NextResponse.json({
    handle: c.handle,
    displayName: c.displayName,
    bio: c.bio,
    priceUnits: c.priceUnits,
    network: network(),
    chainId: chain().chainId,
    asset: chain().usdt,
    refundAfterHours: settings.refundAfterMs() / 3_600_000,
  });
}
