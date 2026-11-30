/**
 * End-to-end through the real x402 stack (x402ResourceServer + withX402FromHTTPServer
 * on the seller, x402Client + ExactEvmScheme + wrapFetchWithPayment on the buyer)
 * and the real browser Self signer. Only the facilitator and the on-chain Self
 * registry are faked.
 */
import { beforeEach, describe, expect, it } from "vitest";
import * as ed from "@noble/ed25519";
import { NextRequest } from "next/server";
import { x402ResourceServer, type FacilitatorClient } from "@x402/core/server";
import { withX402FromHTTPServer, x402HTTPResourceServer } from "@x402/next";
import { ExactEvmScheme as ServerScheme } from "@x402/evm/exact/server";
import { ExactEvmScheme as ClientScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { toBytes } from "viem";
import { handleSend, type PaymentWrapper } from "@/lib/send";
import { sendRouteConfig } from "@/lib/x402";
import { setVerifier } from "@/lib/self";
import { generateKeys, selfSignedFetch, signingMessage, type Ed25519Keys } from "@/lib/selfSign";
import { messages } from "@/lib/store/repo";
import { fresh, seedCreator } from "./helpers";

const settled: { from: string; value: string; to: string }[] = [];

const facilitator: FacilitatorClient = {
  async getSupported() {
    return { kinds: [{ x402Version: 2, scheme: "exact", network: "eip155:42220" }], extensions: [], signers: {} } as never;
  },
  async verify(p) {
    const auth = (p.payload as { authorization: { from: string } }).authorization;
    return { isValid: true, payer: auth.from };
  },
  async settle(p, req) {
    const auth = (p.payload as { authorization: { from: string; to: string; value: string } }).authorization;
    settled.push({ from: auth.from, to: auth.to, value: auth.value });
    expect(req.asset.toLowerCase()).toBe("0x48065fbbe25f71c9282ddf5e1cd6d6a887483d5e");
    return { success: true, transaction: `0xsettle${settled.length}`, payer: auth.from, network: "eip155:42220" } as never;
  },
};

/** Registry: pubkey -> nullifier. Checks the real Ed25519 signature and rejects replays. */
function signatureCheckingRegistry(known: Map<string, bigint>) {
  const seen = new Set<string>();
  setVerifier({
    verify: async ({ signature, timestamp, method, url, body, agentKey }) => {
      const fail = (error: string) => ({ valid: false, error, agentAddress: "", agentKey: "", agentId: 0n, agentCount: 0n, nullifier: 0n });
      if (!agentKey) return fail("no key");
      if (seen.has(signature)) return fail("Replay detected");
      seen.add(signature);
      const msg = signingMessage(timestamp, method, url, body);
      const ok = await ed.verifyAsync(toBytes(signature as `0x${string}`), toBytes(msg), toBytes(agentKey as `0x${string}`));
      if (!ok) return fail("bad signature");
      const n = known.get(agentKey.toLowerCase());
      if (!n) return fail("Agent not verified on-chain");
      return { valid: true, agentAddress: agentKey, agentKey, agentId: 7n, agentCount: 2n, nullifier: n };
    },
  });
}

let withPayment: PaymentWrapper;
let alice1: Ed25519Keys, alice2: Ed25519Keys, bot: Ed25519Keys;

beforeEach(async () => {
  fresh();
  settled.length = 0;
  await seedCreator("alice");
  [alice1, alice2, bot] = await Promise.all([generateKeys(), generateKeys(), generateKeys()]);
  signatureCheckingRegistry(new Map([[alice1.publicKey.toLowerCase(), 42n], [alice2.publicKey.toLowerCase(), 42n]]));
  const rs = new x402ResourceServer(facilitator);
  rs.register("eip155:*", new ServerScheme());
  const http = new x402HTTPResourceServer(rs, sendRouteConfig());
  await http.initialize();
  withPayment = (inner) => withX402FromHTTPServer(inner, http, undefined, undefined, false);
});

/** The app, reachable as a fetch. */
const app: typeof fetch = async (input, init) => {
  const req = new NextRequest(new Request(input as RequestInfo, init));
  const handle = new URL(req.url).pathname.split("/")[3];
  return handleSend(req, handle, withPayment);
};

function senderFetch(keys: Ed25519Keys) {
  const wallet = privateKeyToAccount(generatePrivateKey());
  const client = new x402Client();
  client.register("eip155:*", new ClientScheme(wallet));
  return { wallet, fetch: wrapFetchWithPayment(selfSignedFetch(keys, app), client) };
}

const URL_ = "https://hi.test/api/inbox/alice/send";
const post = (f: typeof fetch, body: string) => f(URL_, { method: "POST", body: JSON.stringify({ body }) });

describe("real x402 + real Self signing", () => {
  it("verified human pays from their own wallet; 2nd agent of same human is refused; bot is blocked", async () => {
    const s1 = senderFetch(alice1);
    const r1 = await post(s1.fetch, "hello from agent 1");
    const j1 = await r1.json();
    expect(r1.status, JSON.stringify(j1)).toBe(200);
    expect(settled).toHaveLength(1);
    expect(settled[0].from).toBe(s1.wallet.address);
    expect(settled[0].to).toBe("0x3333333333333333333333333333333333333333"); // PAY_TO
    expect(settled[0].value).toBe("100000"); // 0.10 USDT
    expect((await messages.get(j1.messageId))?.status).toBe("delivered");

    const s2 = senderFetch(alice2);
    const r2 = await post(s2.fetch, "hello from agent 2");
    expect(r2.status).toBe(429);
    expect(settled).toHaveLength(1); // never charged

    const b = senderFetch(bot);
    const r3 = await post(b.fetch, "spam");
    expect(r3.status).toBe(401);
    expect(settled).toHaveLength(1);
  });
});
