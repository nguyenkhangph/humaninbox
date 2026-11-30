import { HTTPFacilitatorClient, x402ResourceServer, type RouteConfig } from "@x402/core/server";
import { decodePaymentResponseHeader, decodePaymentSignatureHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { BUILDER_CODE, declareBuilderCodeExtension } from "@x402/extensions/builder-code";
import { chain, settings } from "./config";
import { creators } from "./store/repo";

/**
 * x402 seller side, pointed at Celo's own hosted facilitator (api.x402.celo.org).
 * The PayTo is the HumanInbox Altana agent wallet: it receives the fee and later
 * pays the creator (read) or refunds the sender (unread) through Altana `execute`.
 */
let server: x402ResourceServer | undefined;

export function resourceServer(): x402ResourceServer {
  if (server) return server;
  const c = chain();
  const apiKey = settings.x402ApiKey();
  const facilitator = new HTTPFacilitatorClient({
    url: c.facilitator,
    createAuthHeaders: async () => {
      const headers: Record<string, string> = apiKey ? { "X-API-Key": apiKey } : {};
      return { verify: headers, settle: headers, supported: headers };
    },
  });
  server = new x402ResourceServer(facilitator);
  server.register("eip155:*", new ExactEvmScheme());
  return server;
}

/** Extract `handle` from /api/inbox/<handle>/send */
export function handleFromPath(path: string): string | null {
  const m = /^\/api\/inbox\/([a-z0-9_]{3,24})\/send\/?$/.exec(path.split("?")[0]);
  return m ? m[1] : null;
}

export function sendRouteConfig(): RouteConfig {
  const c = chain();
  const payTo = settings.payTo();
  if (!payTo) throw new Error("PAY_TO is not set");
  const code = settings.attributionCode();
  return {
    accepts: {
      scheme: "exact",
      network: c.caip2,
      payTo,
      // Price is per creator. Always an explicit asset: a bare "$0.10" resolves to USDC on Celo.
      price: async (ctx) => {
        const handle = handleFromPath(ctx.path);
        const creator = handle ? await creators.get(handle) : null;
        const amount = creator?.priceUnits ?? settings.defaultPriceUnits().toString();
        return { amount, asset: c.usdt, extra: { ...c.usdtDomain } };
      },
      maxTimeoutSeconds: 120,
    },
    description: "Send one message to a HumanInbox (verified humans only, 1 per day)",
    mimeType: "application/json",
    // ERC-8021 builder code. Celo's facilitator ignores it until it ships tag support,
    // then applies it automatically. That is why PAY_TO is also registered on Loops.
    extensions: code ? { [BUILDER_CODE]: declareBuilderCodeExtension(code) } : undefined,
    unpaidResponseBody: async () => ({
      contentType: "application/json",
      body: { error: "Payment required", hint: "Pay with x402 (USD₮ on Celo). The sender pays from their own wallet." },
    }),
  };
}

/** Who is paying, read from the x402 payment header (EIP-3009 authorization.from). */
export function payerFromRequest(req: Request): `0x${string}` | null {
  const header = req.headers.get("payment-signature") ?? req.headers.get("x-payment");
  if (!header) return null;
  try {
    const payload = decodePaymentSignatureHeader(header) as unknown as {
      payload?: { authorization?: { from?: string } };
    };
    const from = payload.payload?.authorization?.from;
    return from && /^0x[0-9a-fA-F]{40}$/.test(from) ? (from as `0x${string}`) : null;
  } catch {
    return null;
  }
}

export type Settlement = { success: boolean; transaction?: string; payer?: string; network?: string };

export function settlementFromResponse(res: Response): Settlement | null {
  const header = res.headers.get("payment-response") ?? res.headers.get("x-payment-response");
  if (!header) return null;
  try {
    return decodePaymentResponseHeader(header) as Settlement;
  } catch {
    return null;
  }
}
