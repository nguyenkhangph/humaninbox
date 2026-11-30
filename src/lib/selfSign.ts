import * as ed from "@noble/ed25519";
import { getAddress, keccak256, toBytes, toHex, type Hex } from "viem";

/**
 * Browser-safe Self Agent ID signing for Ed25519 agents (no ethers, no Node).
 * Byte-for-byte the same as @selfxyz/agent-sdk's Ed25519Agent.signRequest:
 *   msg = keccak256(utf8(timestamp + METHOD + pathWithQuery + keccak256(utf8(body ?? ""))))
 *   sig = ed25519(msg bytes)
 * The key never leaves the device that created it (ed25519-linked mode).
 */

export function canonicalPath(url: string): string {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://")) {
    const u = new URL(url);
    return (u.pathname || "/") + u.search;
  }
  if (url.startsWith("?")) return `/${url}`;
  if (url.startsWith("/")) return url;
  const u = new URL(url, "http://self.local");
  return (u.pathname || "/") + u.search;
}

export function signingMessage(timestamp: string, method: string, url: string, body?: string): Hex {
  const bodyHash = keccak256(toBytes(body ?? ""));
  return keccak256(toBytes(timestamp + method.toUpperCase() + canonicalPath(url) + bodyHash));
}

export type Ed25519Keys = { privateKey: Hex; publicKey: Hex };

export async function generateKeys(): Promise<Ed25519Keys> {
  const sk = ed.utils.randomSecretKey();
  const pk = await ed.getPublicKeyAsync(sk);
  return { privateKey: toHex(sk), publicKey: toHex(pk) };
}

export async function publicKeyOf(privateKey: Hex): Promise<Hex> {
  return toHex(await ed.getPublicKeyAsync(toBytes(privateKey)));
}

/** Address the registry derives for an Ed25519 agent: last 20 bytes of keccak256(pubkey). */
export function agentAddressOf(publicKey: Hex): `0x${string}` {
  return getAddress(`0x${keccak256(publicKey).slice(-40)}`);
}

/** Sign the raw 32 bytes of a Self registration challenge (not the hex string). */
export async function signChallenge(privateKey: Hex, challengeHash: Hex): Promise<string> {
  const sig = await ed.signAsync(toBytes(challengeHash), toBytes(privateKey));
  return toHex(sig).slice(2); // API wants 128 hex chars, no 0x
}

export async function signRequestHeaders(keys: Ed25519Keys, method: string, url: string, body?: string) {
  const timestamp = Date.now().toString();
  const msg = signingMessage(timestamp, method, url, body);
  const sig = await ed.signAsync(toBytes(msg), toBytes(keys.privateKey));
  return {
    "x-self-agent-key": keys.publicKey,
    "x-self-agent-keytype": "ed25519",
    "x-self-agent-signature": toHex(sig),
    "x-self-agent-timestamp": timestamp,
    "x-self-agent-address": agentAddressOf(keys.publicKey),
  };
}

/**
 * A fetch that Self-signs every request it sends. Hand it to
 * wrapFetchWithPayment: the x402 retry then gets a fresh signature and
 * timestamp, so the verifier's replay protection stays on.
 */
export function selfSignedFetch(keys: Ed25519Keys, baseFetch: typeof fetch = fetch): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.clone().text();
    const headers = new Headers(req.headers);
    if (body && !headers.has("content-type")) headers.set("content-type", "application/json");
    for (const [k, v] of Object.entries(await signRequestHeaders(keys, req.method, req.url, body || undefined))) headers.set(k, v);
    return baseFetch(req.url, { method: req.method, headers, body: body || undefined });
  };
}

/** Self Agent ID REST (CORS: *). */
export const SELF_API = "https://agent-api.self.xyz";

export async function startLinkedRegistration(opts: {
  keys: Ed25519Keys;
  humanAddress: string;
  network: "mainnet" | "testnet";
  apiBase?: string;
}) {
  const api = opts.apiBase ?? SELF_API;
  const pubkey = opts.keys.publicKey.slice(2);
  const ch = await fetch(`${api}/api/agent/register/ed25519-challenge`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ pubkey, network: opts.network, humanAddress: opts.humanAddress }),
  });
  if (!ch.ok) throw new Error(`Self challenge failed: ${ch.status} ${await ch.text()}`);
  const { challengeHash } = (await ch.json()) as { challengeHash: Hex };
  const ed25519Signature = await signChallenge(opts.keys.privateKey, challengeHash);
  const reg = await fetch(`${api}/api/agent/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      mode: "ed25519-linked",
      network: opts.network,
      humanAddress: opts.humanAddress,
      ed25519Pubkey: pubkey,
      ed25519Signature,
    }),
  });
  if (!reg.ok) throw new Error(`Self register failed: ${reg.status} ${await reg.text()}`);
  return (await reg.json()) as {
    sessionToken: string;
    stage: string;
    scanUrl: string;
    deepLink: string;
    expiresAt: string;
    agentAddress: string;
  };
}

/** One status poll. The token rotates every time: always keep the newest. */
export async function pollRegistration(sessionToken: string, apiBase = SELF_API) {
  const r = await fetch(`${apiBase}/api/agent/register/status`, { headers: { authorization: `Bearer ${sessionToken}` } });
  if (r.status === 410) return { stage: "expired" as const, sessionToken };
  if (!r.ok) throw new Error(`Self status ${r.status}`);
  const j = (await r.json()) as { stage: string; sessionToken?: string; agentId?: number | string };
  return { stage: j.stage, sessionToken: j.sessionToken ?? sessionToken, agentId: j.agentId };
}

/** Is this agent key registered and fresh? Unauthenticated read via the registry. */
export async function agentStatus(publicKey: Hex, network: "mainnet" | "testnet", rpcUrl: string) {
  const registry = network === "mainnet" ? "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944" : "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379";
  // isVerifiedAgent(bytes32) = 0x... ; encode by hand to stay dependency-light
  const { encodeFunctionData, decodeFunctionResult, parseAbi } = await import("viem");
  const abi = parseAbi(["function isVerifiedAgent(bytes32) view returns (bool)", "function getAgentId(bytes32) view returns (uint256)"]);
  const call = async (functionName: "isVerifiedAgent" | "getAgentId") => {
    const data = encodeFunctionData({ abi, functionName, args: [publicKey] });
    const r = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: registry, data }, "latest"] }),
    });
    const j = (await r.json()) as { result?: Hex };
    return decodeFunctionResult({ abi, functionName, data: j.result ?? "0x" });
  };
  const [verified, agentId] = await Promise.all([call("isVerifiedAgent"), call("getAgentId")]);
  return { verified: verified as boolean, agentId: (agentId as bigint).toString() };
}
