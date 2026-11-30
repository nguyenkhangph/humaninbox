import { describe, expect, it, vi } from "vitest";
import { Ed25519Agent } from "@selfxyz/agent-sdk";
import { computeSigningMessage } from "@selfxyz/agent-sdk/dist/signing.js";
import { agentAddressOf, generateKeys, signRequestHeaders, signingMessage } from "@/lib/selfSign";

describe("browser Self signer matches @selfxyz/agent-sdk", () => {
  it("builds the same signing message", () => {
    for (const [ts, m, url, body] of [
      ["1764460000000", "post", "https://x.io/api/inbox/alice/send?a=1", '{"body":"hi"}'],
      ["1", "GET", "/api/x", undefined],
      ["2", "POST", "api/rel", ""],
    ] as const) {
      expect(signingMessage(ts, m, url, body)).toBe(computeSigningMessage(ts, m, url, body));
    }
  });

  it("produces byte-identical Ed25519 headers to Ed25519Agent", async () => {
    const keys = await generateKeys();
    const sdk = new Ed25519Agent({ privateKey: keys.privateKey, network: "mainnet" });
    vi.spyOn(Date, "now").mockReturnValue(1764460000000);
    const body = JSON.stringify({ body: "hello" });
    const ours = await signRequestHeaders(keys, "POST", "https://h.io/api/inbox/bob/send", body);
    const theirs = await sdk.signRequest("POST", "https://h.io/api/inbox/bob/send", body);
    vi.restoreAllMocks();
    expect(ours["x-self-agent-signature"]).toBe(theirs["x-self-agent-signature"]);
    expect(ours["x-self-agent-key"].toLowerCase()).toBe(theirs["x-self-agent-key"].toLowerCase());
    expect(agentAddressOf(keys.publicKey)).toBe(sdk.address);
  });
});
