import { NextResponse, type NextRequest } from "next/server";
import { withX402FromHTTPServer, x402HTTPResourceServer } from "@x402/next";
import { handleSend, type PaymentWrapper } from "@/lib/send";
import { resourceServer, sendRouteConfig } from "@/lib/x402";
import { creators, HANDLE_RE } from "@/lib/store/repo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One HTTP resource server per instance; facilitator /supported is fetched once.
let httpServer: x402HTTPResourceServer | undefined;
let ready: Promise<void> | undefined;
async function paymentServer() {
  if (!httpServer) httpServer = new x402HTTPResourceServer(resourceServer(), sendRouteConfig());
  if (!ready) ready = httpServer.initialize().catch((e) => { ready = undefined; throw e; });
  await ready;
  return httpServer;
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ handle: string }> }) {
  const { handle } = await ctx.params;
  if (!HANDLE_RE.test(handle)) return NextResponse.json({ error: "Bad handle" }, { status: 400 });
  // The payment server is only touched after the Self check and the quota passed.
  const withPayment: PaymentWrapper = (inner) => async (paidReq) => {
    let server: x402HTTPResourceServer;
    try {
      server = await paymentServer();
    } catch (e) {
      console.error("[x402] facilitator unavailable:", (e as Error).message);
      return NextResponse.json({ error: "Payments are temporarily unavailable. You were not charged." }, { status: 503 });
    }
    return withX402FromHTTPServer(inner, server, undefined, undefined, false)(paidReq);
  };
  return handleSend(req, handle, withPayment);
}

/** Lets agents discover the price and rules without sending anything. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ handle: string }> }) {
  const { handle } = await ctx.params;
  const c = await creators.get(handle);
  if (!c) return NextResponse.json({ error: "No such inbox" }, { status: 404 });
  return NextResponse.json({
    handle: c.handle,
    priceUnits: c.priceUnits,
    asset: "USDT on Celo (6 decimals)",
    rules: [
      "Requests must be signed by a Self Agent ID agent (x-self-agent-* headers).",
      "One message per human per UTC day, shared across all of that human's agents.",
      "Pay with x402 from your own wallet. Unread messages are refunded by the HumanInbox agent.",
    ],
  });
}
