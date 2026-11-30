import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { verifySelfAgent } from "./self";
import { confirm, nextResetAt, release, reserve } from "./quota";
import { creators, ledger, messages, newId, type Message } from "./store/repo";
import { durableStorageError } from "./store/kv";
import { payerFromRequest, settlementFromResponse } from "./x402";

export const SendBody = z.object({
  body: z.string().trim().min(1, "Message is empty").max(1000, "Max 1000 characters"),
  replyTo: z.string().trim().max(120).optional(),
});

type Handler = (req: NextRequest) => Promise<NextResponse>;
/** Wraps the paid part of the route with x402 (withX402 in prod, a fake in tests). */
export type PaymentWrapper = (inner: Handler) => Handler;

/**
 * POST /api/inbox/:handle/send
 *
 * Order matters, and it is the point of the product:
 *   1. Self Agent ID proof check  -> unverified agents get 401, nothing else runs
 *   2. per-human daily quota      -> a 2nd agent of the same human gets 429, before any payment
 *   3. x402 payment               -> 402 until the sender pays from their own wallet
 *   4. store the message, settle  -> slot confirmed only when settlement succeeded
 */
export async function handleSend(req: NextRequest, handle: string, withPayment: PaymentWrapper): Promise<NextResponse> {
  const storageErr = durableStorageError();
  if (storageErr) return NextResponse.json({ error: storageErr }, { status: 503 });
  const creator = await creators.get(handle);
  if (!creator) return NextResponse.json({ error: "No such inbox" }, { status: 404 });

  // The Self signature covers the exact body bytes, so read them raw, once.
  const rawBody = await req.clone().text();

  // ── 1. Self Agent ID: verify BEFORE serving, charging or limiting ──
  const self = await verifySelfAgent(req, rawBody);
  if (!self.ok) {
    if (self.status === 401) {
      await ledger.add({ kind: "blocked_unverified", handle, note: self.error, from: req.headers.get("x-self-agent-address") ?? undefined });
    }
    return NextResponse.json({ error: self.error, rule: "Only humans verified with Self can write here." }, { status: self.status });
  }

  let parsed: z.infer<typeof SendBody>;
  try {
    parsed = SendBody.parse(JSON.parse(rawBody || "{}"));
  } catch (e) {
    const msg = e instanceof z.ZodError ? e.issues[0]?.message : "Body must be JSON";
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  // ── 2. One message per human per day, shared across all of that human's agents ──
  const reservation = await reserve(self.humanKey, self.agentAddress);
  if (!reservation) {
    await ledger.add({ kind: "blocked_quota", handle, from: self.agentAddress, note: `agentId ${self.agentId} (human has ${self.agentCount} agents)` });
    return NextResponse.json(
      {
        error: "Daily limit reached: this person already sent their message today (all of their agents share one).",
        resetsAt: nextResetAt(),
      },
      { status: 429 },
    );
  }

  const messageId = newId("msg");

  // ── 3 + 4. Paid section: only reached by a verified human with a free slot ──
  const paid = withPayment(async (paidReq) => {
    const payer = payerFromRequest(paidReq);
    if (!payer) return NextResponse.json({ error: "Could not read payer from x402 payment" }, { status: 400 });
    const m: Message = {
      id: messageId,
      handle,
      body: parsed.body,
      replyTo: parsed.replyTo || undefined,
      senderWallet: payer,
      creatorWallet: creator.wallet,
      agentAddress: self.agentAddress,
      agentId: self.agentId.toString(),
      nullifierHash: self.humanKey,
      priceUnits: creator.priceUnits,
      createdAt: Date.now(),
      status: "pending_payment", // becomes "delivered" once settlement is confirmed below
    };
    await messages.create(m);
    return NextResponse.json({ ok: true, messageId });
  });

  let res: NextResponse;
  try {
    res = await paid(req);
  } catch (e) {
    await release(reservation);
    await messages.remove(messageId);
    throw e;
  }

  const settlement = settlementFromResponse(res);
  if (res.status === 200 && settlement?.success) {
    await confirm(reservation, messageId, self.agentAddress);
    const m = await messages.update(messageId, { status: "delivered", paymentTx: settlement.transaction });
    await ledger.add({
      kind: "x402_payment",
      txHash: settlement.transaction,
      from: settlement.payer ?? m?.senderWallet,
      amountUnits: creator.priceUnits,
      handle,
      messageId,
      note: `Self agentId ${self.agentId}`,
    });
    // Return a fresh response carrying the settlement headers plus the tx hash.
    const body = { ok: true, messageId, paymentTx: settlement.transaction, explorer: settlement.transaction };
    const out = NextResponse.json(body, { status: 200 });
    res.headers.forEach((v, k) => {
      if (k.toLowerCase().includes("payment")) out.headers.set(k, v);
    });
    out.headers.set("Access-Control-Expose-Headers", "PAYMENT-RESPONSE, X-PAYMENT-RESPONSE, PAYMENT-REQUIRED");
    return out;
  }

  // 402 (no payment yet), a failed settlement, or any error: free the slot again.
  await release(reservation);
  await messages.remove(messageId);
  res.headers.set("Access-Control-Expose-Headers", "PAYMENT-RESPONSE, X-PAYMENT-RESPONSE, PAYMENT-REQUIRED");
  return res;
}
