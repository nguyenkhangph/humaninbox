import { verifyTx } from "@celo/attribution-tags";
import { kv } from "./store/kv";
import { agentState, ledger, messages, type LedgerEvent } from "./store/repo";
import { publicClient } from "./altana";
import { chain, ERC8004_REGISTRY, network, settings } from "./config";

export type TagInfo = { codes: string[]; schemaId?: number; checkedAt: number } | { codes: []; none: true; checkedAt: number };

/** Read the ERC-8021 suffix of a tx once and cache it (txs are immutable). */
export async function tagOf(txHash: string): Promise<TagInfo | null> {
  const key = `hi:tag:${txHash.toLowerCase()}`;
  const cached = await kv().get<TagInfo>(key);
  if (cached) return cached;
  try {
    const decoded = await verifyTx({ client: publicClient() as never, hash: txHash as `0x${string}` });
    const info: TagInfo = decoded
      ? { codes: decoded.codes, schemaId: decoded.schemaId, checkedAt: Date.now() }
      : { codes: [], none: true, checkedAt: Date.now() };
    await kv().set(key, info);
    return info;
  } catch {
    return null; // RPC hiccup: try again next load
  }
}

export async function buildProof() {
  const team = settings.teamAddresses();
  const [events, st, all] = await Promise.all([ledger.list(300), agentState.get(), messages.listAll(1000)]);
  const withTx = events.filter((e) => e.txHash);
  const tags = Object.fromEntries(await Promise.all(withTx.slice(0, 60).map(async (e) => [e.txHash!, await tagOf(e.txHash!)] as const)));

  const payments = events.filter((e) => e.kind === "x402_payment");
  const external = payments.filter((e) => e.from && !team.has(e.from.toLowerCase()));
  const humans = new Set(all.filter((m) => m.status !== "pending_payment").map((m) => m.nullifierHash));
  const sum = (xs: LedgerEvent[]) => xs.reduce((a, e) => a + BigInt(e.amountUnits ?? "0"), 0n).toString();

  return {
    network: network(),
    chainId: chain().chainId,
    explorer: chain().explorer,
    attributionCode: settings.attributionCode() ?? null,
    payTo: settings.payTo() ?? null,
    erc8004Registry: ERC8004_REGISTRY,
    selfTeamAgentId: settings.selfTeamAgentId() ?? null,
    agent: {
      status: st.status,
      walletAddress: st.walletAddress ?? null,
      erc8004AgentId: st.erc8004AgentId ?? null,
      grantTx: st.grantTx ?? null,
      revokeTx: st.revokeTx ?? null,
      stoppedReason: st.stoppedReason ?? null,
      stoppedAt: st.stoppedAt ?? null,
      lastTickAt: st.lastTickAt ?? null,
    },
    stats: {
      payments: payments.length,
      paymentVolumeUnits: sum(payments),
      externalPayments: external.length,
      externalPayers: new Set(external.map((e) => e.from!.toLowerCase())).size,
      externalVolumeUnits: sum(external),
      verifiedHumans: humans.size,
      blockedUnverified: events.filter((e) => e.kind === "blocked_unverified").length,
      blockedQuota: events.filter((e) => e.kind === "blocked_quota").length,
      payouts: events.filter((e) => e.kind === "execute_payout").length,
      refunds: events.filter((e) => e.kind === "execute_refund").length,
    },
    events: events.map((e) => ({
      ...e,
      payerIsTeam: e.from ? team.has(e.from.toLowerCase()) : undefined,
      tag: e.txHash ? tags[e.txHash] ?? null : undefined,
    })),
  };
}
