"use client";
import { agentStatus, generateKeys, type Ed25519Keys } from "@/lib/selfSign";
import { CHAIN, NETWORK } from "./wallet";

/**
 * The sender's Self agent key lives in this browser only (ed25519-linked:
 * the human's wallet is the guardian, the key never goes to a server).
 */
type Stored = Ed25519Keys & { agentId?: string };

const keyFor = (wallet: string) => `hi:self-agent:${NETWORK}:${wallet.toLowerCase()}`;

export function loadAgent(wallet: string): Stored | null {
  try {
    const raw = localStorage.getItem(keyFor(wallet));
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

export async function loadOrCreateAgent(wallet: string): Promise<Stored> {
  const existing = loadAgent(wallet);
  if (existing) return existing;
  const keys = await generateKeys();
  const s: Stored = { ...keys };
  try {
    localStorage.setItem(keyFor(wallet), JSON.stringify(s));
  } catch {
    /* private mode: key lives for this tab only */
  }
  return s;
}

export function saveAgentId(wallet: string, agentId: string) {
  const s = loadAgent(wallet);
  if (!s) return;
  localStorage.setItem(keyFor(wallet), JSON.stringify({ ...s, agentId }));
}

export async function isVerified(keys: Ed25519Keys) {
  try {
    return await agentStatus(keys.publicKey, NETWORK, CHAIN.rpcUrls.default.http[0]);
  } catch {
    return { verified: false, agentId: "0" };
  }
}
