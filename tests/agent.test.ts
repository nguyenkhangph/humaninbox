import { beforeEach, describe, expect, it } from "vitest";
import { agentTick, dueAction } from "@/lib/altana";
import { agentState, ledger, messages, type Message } from "@/lib/store/repo";
import { fresh } from "./helpers";

const session = { walletAddress: "0x3333333333333333333333333333333333333333", expiry: 9e9 } as never;

function msg(p: Partial<Message>): Message {
  return {
    id: p.id ?? "m1",
    handle: "alice",
    body: "x",
    senderWallet: "0x2222222222222222222222222222222222222222",
    creatorWallet: "0x1111111111111111111111111111111111111111",
    agentAddress: "a",
    agentId: "1",
    nullifierHash: "h",
    priceUnits: "100000",
    createdAt: Date.now(),
    status: "delivered",
    ...p,
  };
}

beforeEach(async () => {
  fresh();
  process.env.ATTRIBUTION_CODE = "test_code";
  process.env.REFUND_AFTER_HOURS = "72";
  await agentState.set({ status: "running" });
});

describe("HumanInbox agent (Altana execute)", () => {
  it("knows what it owes", () => {
    const now = Date.now();
    expect(dueAction(msg({ status: "read" }), now)?.kind).toBe("payout");
    expect(dueAction(msg({ status: "delivered", createdAt: now - 73 * 3600_000 }), now)?.kind).toBe("refund");
    expect(dueAction(msg({ status: "delivered" }), now)).toBeNull();
    expect(dueAction(msg({ status: "paid_out" }), now)).toBeNull();
  });

  it("demo 4: pays the creator for a read message and refunds an unread one, via execute", async () => {
    await messages.create(msg({ id: "read1", status: "read" }));
    await messages.create(msg({ id: "old1", status: "delivered", createdAt: Date.now() - 80 * 3600_000 }));
    const calls: string[] = [];
    const r = await agentTick(
      { isLive: async () => true, execute: async (_s, c) => (calls.push(c[0].data), { status: "CONFIRMED", transactionHash: `0xtx${calls.length}` }) },
      session,
    );
    expect(r.status).toBe("running");
    expect(r.done.map((d) => d.kind).sort()).toEqual(["payout", "refund"]);
    expect((await messages.get("read1"))?.status).toBe("paid_out");
    expect((await messages.get("old1"))?.status).toBe("refunded");
    expect(calls.every((d) => d.startsWith("0xa9059cbb"))).toBe(true); // USDT.transfer only
  });

  it("demo 5: after the session is revoked the agent stops and sends nothing", async () => {
    await messages.create(msg({ id: "read1", status: "read" }));
    let executed = 0;
    const r = await agentTick({ isLive: async () => false, execute: async () => (executed++, { status: "CONFIRMED" }) }, session);
    expect(r.status).toBe("stopped");
    expect(executed).toBe(0);
    expect((await agentState.get()).status).toBe("stopped");
    expect((await ledger.list()).some((e) => e.kind === "agent_stopped")).toBe(true);
    // and it stays stopped
    const again = await agentTick({ isLive: async () => true, execute: async () => (executed++, { status: "CONFIRMED" }) }, session);
    expect(again.status).toBe("stopped");
    expect(executed).toBe(0);
  });

  it("stops if execute is refused mid-run because the key is gone", async () => {
    await messages.create(msg({ id: "read1", status: "read" }));
    let live = true;
    const r = await agentTick(
      {
        isLive: async () => live,
        execute: async () => {
          live = false;
          throw new Error("KeyDoesNotExist");
        },
      },
      session,
    );
    expect(r.status).toBe("stopped");
    expect((await messages.get("read1"))?.status).toBe("read");
  });
});
