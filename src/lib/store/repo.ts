import { kv } from "./kv";

export type Creator = {
  handle: string; // [a-z0-9_]{3,24}
  displayName: string;
  bio: string;
  wallet: `0x${string}`; // where read-message payouts go
  priceUnits: string; // USDT base units (6 decimals)
  createdAt: number;
};

export type MessageStatus =
  | "pending_payment" // stored by the handler, settlement not confirmed yet
  | "delivered" // paid, waiting for the creator
  | "read" // creator opened it; agent owes the creator a payout
  | "paid_out" // agent paid the creator via execute
  | "refund_due" // unread past the deadline; agent owes the sender a refund
  | "refunded"; // agent refunded the sender via execute

export type Message = {
  id: string;
  handle: string;
  body: string;
  replyTo?: string; // optional contact the sender chose to share
  senderWallet: `0x${string}`; // the wallet that paid (x402 payer)
  creatorWallet: `0x${string}`; // snapshot of where the payout goes
  agentAddress: string; // Self agent that signed the request
  agentId: string; // Self Agent ID (on-chain NFT id)
  nullifierHash: string; // short hash of the human nullifier, never the raw value
  priceUnits: string;
  createdAt: number;
  status: MessageStatus;
  paymentTx?: string;
  readAt?: number;
  settleTx?: string; // payout or refund tx (Altana execute)
  settleError?: string;
};

export type LedgerKind =
  | "x402_payment"
  | "execute_payout"
  | "execute_refund"
  | "session_grant"
  | "session_revoke"
  | "agent_stopped"
  | "erc8004_register"
  | "blocked_unverified"
  | "blocked_quota";

export type LedgerEvent = {
  id: string;
  kind: LedgerKind;
  at: number;
  txHash?: string;
  from?: string;
  to?: string;
  amountUnits?: string;
  handle?: string;
  messageId?: string;
  note?: string;
};

export type AgentState = {
  status: "running" | "stopped";
  walletAddress?: string;
  session?: unknown; // SerializedSession from @altananetwork/sdk
  sessionKeyId?: string;
  grantTx?: string;
  revokeTx?: string;
  erc8004AgentId?: string;
  stoppedAt?: number;
  stoppedReason?: string;
  lastTickAt?: number;
};

const K = {
  creator: (h: string) => `hi:creator:${h}`,
  creatorByWallet: (w: string) => `hi:creator-wallet:${w.toLowerCase()}`,
  creators: "hi:creators",
  msg: (id: string) => `hi:msg:${id}`,
  inbox: (h: string) => `hi:inbox:${h}`,
  allMsgs: "hi:msgs",
  ledger: "hi:ledger",
  ledgerItem: (id: string) => `hi:ledger:${id}`,
  agent: "hi:agent",
};

export function newId(prefix: string) {
  const rnd = crypto.getRandomValues(new Uint8Array(8));
  return `${prefix}_${Date.now().toString(36)}${Array.from(rnd, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export const HANDLE_RE = /^[a-z0-9_]{3,24}$/;
export const RESERVED_HANDLES = new Set(["api", "inbox", "proof", "new", "admin", "agent", "humaninbox"]);

export const creators = {
  get: (handle: string) => kv().get<Creator>(K.creator(handle.toLowerCase())),
  byWallet: async (wallet: string) => {
    const h = await kv().get<string>(K.creatorByWallet(wallet));
    return h ? creators.get(h) : null;
  },
  /** Claims a handle; false if taken by someone else. */
  async upsert(c: Creator): Promise<boolean> {
    const existing = await creators.get(c.handle);
    if (existing && existing.wallet.toLowerCase() !== c.wallet.toLowerCase()) return false;
    await kv().set(K.creator(c.handle), existing ? { ...c, createdAt: existing.createdAt } : c);
    await kv().set(K.creatorByWallet(c.wallet), c.handle);
    if (!existing) await kv().lpush(K.creators, c.handle);
    return true;
  },
};

export const messages = {
  get: (id: string) => kv().get<Message>(K.msg(id)),
  async create(m: Message) {
    await kv().set(K.msg(m.id), m);
    await kv().lpush(K.inbox(m.handle), m.id);
    await kv().lpush(K.allMsgs, m.id);
  },
  async update(id: string, patch: Partial<Message>) {
    const m = await messages.get(id);
    if (!m) return null;
    const next = { ...m, ...patch };
    await kv().set(K.msg(id), next);
    return next;
  },
  async remove(id: string) {
    // Lists may keep a dangling id; readers skip missing rows.
    await kv().del(K.msg(id));
  },
  async listInbox(handle: string, limit = 100) {
    const ids = await kv().lrange(K.inbox(handle), 0, limit - 1);
    const rows = await Promise.all(ids.map((id) => messages.get(id)));
    return rows.filter((m): m is Message => !!m && m.status !== "pending_payment");
  },
  async listAll(limit = 500) {
    const ids = await kv().lrange(K.allMsgs, 0, limit - 1);
    const rows = await Promise.all(ids.map((id) => messages.get(id)));
    return rows.filter((m): m is Message => !!m);
  },
};

export const ledger = {
  async add(e: Omit<LedgerEvent, "id" | "at"> & { at?: number }) {
    const ev: LedgerEvent = { id: newId("ev"), at: e.at ?? Date.now(), ...e };
    await kv().set(K.ledgerItem(ev.id), ev);
    await kv().lpush(K.ledger, ev.id);
    return ev;
  },
  async list(limit = 200) {
    const ids = await kv().lrange(K.ledger, 0, limit - 1);
    const rows = await Promise.all(ids.map((id) => kv().get<LedgerEvent>(K.ledgerItem(id))));
    return rows.filter((e): e is LedgerEvent => !!e);
  },
};

export const agentState = {
  get: async () => (await kv().get<AgentState>(K.agent)) ?? { status: "stopped" as const, stoppedReason: "not set up" },
  set: (s: AgentState) => kv().set(K.agent, s),
  async patch(p: Partial<AgentState>) {
    const cur = await agentState.get();
    const next = { ...cur, ...p } as AgentState;
    await kv().set(K.agent, next);
    return next;
  },
};
