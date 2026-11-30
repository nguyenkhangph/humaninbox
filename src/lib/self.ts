import { createHash } from "node:crypto";
import { SelfAgentVerifier } from "@selfxyz/agent-sdk";
import { network } from "./config";

/**
 * Self Agent ID gate. This is the ONLY place a request is accepted as coming
 * from a verified human. The send route calls `verifySelfAgent()` before it
 * touches the quota, the x402 payment, or the inbox.
 *
 * Why sybilLimit(10) and not the default 1: one person may run several agents
 * (phone browser + a script). We allow them, but the daily quota below is keyed
 * by the human's nullifier, so all of a person's agents share ONE message a day.
 * Note: the SDK only returns `nullifier` when the sybil check is on (limit > 0).
 */
let verifier: SelfAgentVerifier | undefined;

export function getVerifier(): SelfAgentVerifier {
  if (!verifier) {
    verifier = SelfAgentVerifier.create()
      .network(network())
      .requireSelfProvider(true) // proof must come from Self, not a third-party provider
      .sybilLimit(10)
      .replayProtection(true)
      .build();
  }
  return verifier;
}

/** Tests inject a fake. */
export function setVerifier(v: Pick<SelfAgentVerifier, "verify"> | undefined) {
  verifier = v as SelfAgentVerifier | undefined;
}

export type SelfCheck =
  | {
      ok: true;
      agentAddress: string;
      agentId: bigint;
      agentCount: bigint;
      nullifier: bigint;
      /** sha256 of the nullifier: what we store and show, never the raw value */
      humanKey: string;
    }
  | { ok: false; status: 401 | 429 | 503; error: string };

export function humanKeyOf(nullifier: bigint): string {
  return createHash("sha256").update(`humaninbox:${nullifier.toString()}`).digest("hex").slice(0, 32);
}

/**
 * Verify the x-self-agent-* headers of a request against the on-chain
 * SelfAgentRegistry (Celo mainnet 0xaC3DF9AB…5944).
 *
 * `rawBody` must be the exact bytes received: the signature covers them.
 */
export async function verifySelfAgent(req: Request, rawBody: string): Promise<SelfCheck> {
  const h = req.headers;
  const signature = h.get("x-self-agent-signature");
  const timestamp = h.get("x-self-agent-timestamp");
  if (!signature || !timestamp) {
    return { ok: false, status: 401, error: "Not a verified human: missing Self Agent ID signature" };
  }

  let result;
  try {
    // ── PROOF CHECK ─────────────────────────────────────────────────────────
    // SelfAgentVerifier recovers the signer from the signature (headers are not
    // trusted), then reads the registry: isVerifiedAgent, proof freshness,
    // Self proof provider, sybil count and the human nullifier.
    result = await getVerifier().verify({
      signature,
      timestamp,
      method: req.method,
      url: new URL(req.url).pathname + new URL(req.url).search,
      body: rawBody || undefined,
      keytype: h.get("x-self-agent-keytype") ?? undefined,
      agentKey: h.get("x-self-agent-key") ?? undefined,
    });
    // ────────────────────────────────────────────────────────────────────────
  } catch (e) {
    // Fail closed: if the chain cannot be read, nobody gets served.
    return { ok: false, status: 503, error: `Self registry unreachable: ${(e as Error).message}` };
  }

  if (!result.valid) {
    const status = result.retryAfterMs ? 429 : 401;
    return { ok: false, status, error: result.error ?? "Agent is not verified by Self" };
  }
  if (result.nullifier === 0n) {
    // Defensive: without a nullifier we cannot apply the per-human limit.
    return { ok: false, status: 401, error: "Self proof has no human nullifier" };
  }
  return {
    ok: true,
    agentAddress: result.agentAddress,
    agentId: result.agentId,
    agentCount: result.agentCount,
    nullifier: result.nullifier,
    humanKey: humanKeyOf(result.nullifier),
  };
}
