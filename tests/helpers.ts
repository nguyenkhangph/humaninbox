import { NextRequest, NextResponse } from "next/server";
import { encodePaymentResponseHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import { MemoryKV, setKV } from "@/lib/store/kv";
import { setVerifier } from "@/lib/self";
import type { PaymentWrapper } from "@/lib/send";
import { creators } from "@/lib/store/repo";

export const CREATOR = "0x1111111111111111111111111111111111111111" as const;
export const SENDER = "0x2222222222222222222222222222222222222222" as const;

/** Agents known to the fake registry: address -> { valid, nullifier } */
export function fakeRegistry(agents: Record<string, { nullifier: bigint; agentId: bigint } | null>) {
  setVerifier({
    verify: async ({ signature }) => {
      // In tests the "signature" header carries the agent address.
      const a = agents[signature];
      if (!a) {
        return { valid: false, error: "Agent not verified on-chain", agentAddress: signature, agentKey: "", agentId: 0n, agentCount: 0n, nullifier: 0n };
      }
      return { valid: true, agentAddress: signature, agentKey: "", agentId: a.agentId, agentCount: 2n, nullifier: a.nullifier };
    },
  });
}

export function fresh() {
  setKV(new MemoryKV());
  process.env.PAY_TO = "0x3333333333333333333333333333333333333333";
  process.env.DAILY_LIMIT_PER_HUMAN = "1";
}

export async function seedCreator(handle = "alice") {
  await creators.upsert({ handle, displayName: "Alice", bio: "", wallet: CREATOR, priceUnits: "100000", createdAt: Date.now() });
}

/** A stand-in for withX402: 402 without a payment header, settles otherwise. */
export function fakePayment(opts: { settle?: "ok" | "fail" } = {}): PaymentWrapper {
  return (inner) => async (req) => {
    const hdr = req.headers.get("payment-signature");
    if (!hdr) return NextResponse.json({ error: "Payment required" }, { status: 402 });
    const res = await inner(req);
    if (res.status >= 400) return res;
    if (opts.settle === "fail") return NextResponse.json({ error: "settle failed" }, { status: 402 });
    res.headers.set(
      "PAYMENT-RESPONSE",
      encodePaymentResponseHeader({ success: true, transaction: "0xabc123", payer: SENDER, network: "eip155:42220" } as never),
    );
    return res;
  };
}

export function sendReq(handle: string, agent: string | null, body: unknown, paid = false) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (agent) {
    headers["x-self-agent-signature"] = agent;
    headers["x-self-agent-timestamp"] = String(Date.now());
  }
  if (paid) {
    headers["payment-signature"] = encodePaymentSignatureHeader({
      x402Version: 2,
      payload: { authorization: { from: SENDER } },
    } as never);
  }
  return new NextRequest(`https://hi.test/api/inbox/${handle}/send`, { method: "POST", headers, body: JSON.stringify(body) });
}
