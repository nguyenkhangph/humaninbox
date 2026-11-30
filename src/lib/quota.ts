import { kv } from "./store/kv";
import { settings } from "./config";

/**
 * One message per human per UTC day, shared by every agent of that human.
 * Keyed by the Self nullifier hash (see self.ts), never by agent address.
 *
 * Two phases so nobody pays for a message that is then rejected, and nobody
 * gets a free second message by racing two agents:
 *   reserve()  - atomic SET NX before the x402 payment is verified
 *   confirm()  - after settlement succeeded (slot stays used until UTC midnight)
 *   release()  - if payment was missing or failed (slot frees up again)
 */

export function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

function secondsUntilUtcMidnight(now = Date.now()): number {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(60, Math.ceil((next - now) / 1000));
}

function key(humanKey: string, slot: number, now: number) {
  return `hi:quota:${utcDay(now)}:${humanKey}:${slot}`;
}

export type Reservation = { key: string; token: string };

type SlotValue = { state: "reserved" | "used"; token: string; at: number; agent: string; messageId?: string };

const RESERVATION_TTL_S = 120; // a pending x402 round-trip never holds a slot longer than this

export async function reserve(humanKey: string, agentAddress: string, now = Date.now()): Promise<Reservation | null> {
  const limit = settings.dailyLimitPerHuman();
  const token = crypto.randomUUID();
  for (let slot = 0; slot < limit; slot++) {
    const k = key(humanKey, slot, now);
    const ok = await kv().set(k, { state: "reserved", token, at: now, agent: agentAddress } satisfies SlotValue, {
      nx: true,
      exSeconds: RESERVATION_TTL_S,
    });
    if (ok) return { key: k, token };
  }
  return null;
}

export async function confirm(r: Reservation, messageId: string, agentAddress: string, now = Date.now()) {
  const cur = await kv().get<SlotValue>(r.key);
  if (cur && cur.token !== r.token) return; // someone else's slot; never overwrite
  await kv().set(r.key, { state: "used", token: r.token, at: now, agent: agentAddress, messageId } satisfies SlotValue, {
    exSeconds: secondsUntilUtcMidnight(now) + 3600,
  });
}

export async function release(r: Reservation) {
  const cur = await kv().get<SlotValue>(r.key);
  if (cur && cur.token === r.token && cur.state === "reserved") await kv().del(r.key);
}

export function nextResetAt(now = Date.now()): string {
  return new Date(now + secondsUntilUtcMidnight(now) * 1000).toISOString();
}
