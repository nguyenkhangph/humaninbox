import {
  accountHasKey,
  altanaErrorOf,
  CELO,
  CELO_SEPOLIA,
  createClient,
  deserializeSession,
  keyHashForSessionOrKey,
  signerFromPrivateKey,
  type Client,
  type Session,
  type SerializedSession,
} from "@altananetwork/sdk";
import { createPublicClient, encodeFunctionData, erc20Abi, http, type Address, type Hex } from "viem";
import { celo, celoSepolia } from "viem/chains";
import { assertAttributionCode, chain, network, settings } from "./config";
import { agentState, ledger, messages, type Message } from "./store/repo";

/**
 * The HumanInbox agent runs from a non-custodial Altana smart wallet on Celo,
 * under a session key the admin grants with:
 *   - a spend cap   (USDT per day, enforced on-chain inside `execute`)
 *   - an allowlist  (only USDT.transfer)
 *   - an expiry
 * Every `execute` carries the ERC-8021 tag "altana,<ATTRIBUTION_CODE>".
 * After its first action the SDK registers the wallet in ERC-8004 on Celo.
 */

export function altanaNetwork() {
  return network() === "mainnet" ? CELO : CELO_SEPOLIA;
}

export function altanaClient(): Client {
  return createClient({
    chains: [altanaNetwork()],
    // Throws if missing: the tag has to be on the very first transaction.
    appCode: assertAttributionCode(settings.attributionCode()),
    agentIdentity: {
      name: "HumanInbox Agent",
      description:
        "Holds HumanInbox x402 fees. Pays the creator when a message is read, refunds the sender when it is not. Runs under a capped Altana session key.",
      endpoint: process.env.PUBLIC_BASE_URL ? `${process.env.PUBLIC_BASE_URL}/proof` : undefined,
    },
  });
}

export function publicClient() {
  return createPublicClient({ chain: network() === "mainnet" ? celo : celoSepolia, transport: http(chain().rpcUrl) });
}

/** Session permissions: the whole security story of the agent, in one place. */
export function sessionPermissions() {
  const c = chain();
  return {
    calls: [{ to: c.usdt, signature: "transfer(address,uint256)" }],
    spend: [{ token: c.usdt, limit: settings.sessionCapUnits(), period: "day" as const }],
  };
}

export async function loadSession(): Promise<Session | null> {
  const st = await agentState.get();
  const key = process.env.ALTANA_SESSION_PRIVATE_KEY as Hex | undefined;
  if (!st.session || !key) return null;
  return deserializeSession(st.session as SerializedSession, signerFromPrivateKey(key));
}

export function transferCall(to: Address, amount: bigint) {
  return { to: chain().usdt, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] }) };
}

/** Is the session key still authorized on the account? Throws on RPC failure. */
export async function sessionIsLive(session: Session): Promise<boolean> {
  if (session.expiry * 1000 <= Date.now()) return false;
  return accountHasKey(publicClient() as never, session.walletAddress, keyHashForSessionOrKey(session));
}

export type TickResult = {
  status: "running" | "stopped";
  stoppedReason?: string;
  done: { messageId: string; kind: "payout" | "refund"; tx?: string; error?: string }[];
};

type Deps = {
  execute: (session: Session, calls: ReturnType<typeof transferCall>[]) => Promise<{ status: string; transactionHash?: string }>;
  isLive: (session: Session) => Promise<boolean>;
  now: () => number;
};

const defaultDeps = (): Deps => {
  const client = altanaClient();
  return {
    execute: (session, calls) => client.execute({ session, calls }),
    isLive: sessionIsLive,
    now: () => Date.now(),
  };
};

/** What the agent owes for one message, if anything. */
export function dueAction(m: Message, now: number): { kind: "payout" | "refund"; to: Address; amount: bigint } | null {
  const amount = BigInt(m.priceUnits);
  if (m.status === "read") return { kind: "payout", to: m.creatorWallet, amount };
  if (m.status === "refund_due" || (m.status === "delivered" && now - m.createdAt > settings.refundAfterMs())) {
    return { kind: "refund", to: m.senderWallet, amount };
  }
  return null;
}

async function stop(reason: string) {
  const st = await agentState.get();
  if (st.status === "stopped") return;
  await agentState.patch({ status: "stopped", stoppedAt: Date.now(), stoppedReason: reason });
  await ledger.add({ kind: "agent_stopped", note: reason });
}

/**
 * One pass of the agent: settle everything it owes, through `execute`, inside
 * the session cap. If the session was revoked or expired, it stops for good
 * and does nothing else until a new session is granted.
 */
export async function agentTick(depsIn?: Partial<Deps>, loaded?: Session | null): Promise<TickResult> {
  const st = await agentState.get();
  if (st.status === "stopped") return { status: "stopped", stoppedReason: st.stoppedReason, done: [] };

  const session = loaded === undefined ? await loadSession() : loaded;
  if (!session) {
    await stop("no session configured");
    return { status: "stopped", stoppedReason: "no session configured", done: [] };
  }
  const deps = { ...defaultDeps(), ...depsIn } as Deps;

  // Check the key on-chain before acting: a revoke takes effect immediately.
  if (!(await deps.isLive(session))) {
    await stop("session revoked or expired on-chain");
    return { status: "stopped", stoppedReason: "session revoked or expired on-chain", done: [] };
  }

  const done: TickResult["done"] = [];
  const now = deps.now();
  for (const m of await messages.listAll()) {
    const action = dueAction(m, now);
    if (!action || !action.to) continue;
    try {
      const r = await deps.execute(session, [transferCall(action.to, action.amount)]);
      if (r.status !== "CONFIRMED") throw new Error(`execute ${r.status}`);
      await messages.update(m.id, { status: action.kind === "payout" ? "paid_out" : "refunded", settleTx: r.transactionHash, settleError: undefined });
      await ledger.add({
        kind: action.kind === "payout" ? "execute_payout" : "execute_refund",
        txHash: r.transactionHash,
        from: session.walletAddress,
        to: action.to,
        amountUnits: action.amount.toString(),
        handle: m.handle,
        messageId: m.id,
      });
      done.push({ messageId: m.id, kind: action.kind, tx: r.transactionHash });
    } catch (e) {
      const err = altanaErrorOf(e);
      const code = err?.code;
      const text = err ? `${err.code}: ${err.statement}` : (e as Error).message;
      // Revoked / expired / not permitted: the session is no longer ours to use. Stop.
      if (code === "session_expired" || code === "call_not_permitted" || !(await deps.isLive(session).catch(() => true))) {
        await stop(`execute refused: ${text}`);
        done.push({ messageId: m.id, kind: action.kind, error: text });
        return { status: "stopped", stoppedReason: text, done };
      }
      // Over the daily cap or out of fee balance: leave it for the next tick.
      await messages.update(m.id, { settleError: text });
      done.push({ messageId: m.id, kind: action.kind, error: text });
      if (code === "spend_limit_exceeded") break;
    }
  }
  await agentState.patch({ lastTickAt: Date.now() });
  return { status: "running", done };
}
