import { beforeEach, describe, expect, it } from "vitest";
import { handleSend } from "@/lib/send";
import { ledger, messages } from "@/lib/store/repo";
import { fakePayment, fakeRegistry, fresh, sendReq, seedCreator } from "./helpers";

const HUMAN_A = 111n;
const HUMAN_B = 222n;

beforeEach(async () => {
  fresh();
  await seedCreator("alice");
  fakeRegistry({
    agentA1: { nullifier: HUMAN_A, agentId: 1n },
    agentA2: { nullifier: HUMAN_A, agentId: 2n }, // same human, second agent
    agentB1: { nullifier: HUMAN_B, agentId: 3n },
  });
});

const pay = fakePayment();
const msg = { body: "Hi Alice, loved your talk." };

describe("POST /api/inbox/:handle/send", () => {
  it("demo 1: an unverified agent is blocked with 401 before any payment", async () => {
    const r1 = await handleSend(sendReq("alice", null, msg), "alice", pay);
    expect(r1.status).toBe(401);
    const r2 = await handleSend(sendReq("alice", "botX", msg), "alice", pay);
    expect(r2.status).toBe(401);
    expect((await ledger.list()).filter((e) => e.kind === "blocked_unverified")).toHaveLength(2);
  });

  it("demo 2: a verified human gets 402, pays, and the message is delivered", async () => {
    const challenge = await handleSend(sendReq("alice", "agentA1", msg), "alice", pay);
    expect(challenge.status).toBe(402);
    const ok = await handleSend(sendReq("alice", "agentA1", msg, true), "alice", pay);
    expect(ok.status).toBe(200);
    const json = await ok.json();
    expect(json.paymentTx).toBe("0xabc123");
    const m = await messages.get(json.messageId);
    expect(m?.status).toBe("delivered");
    expect(m?.senderWallet).toBe("0x2222222222222222222222222222222222222222");
    expect(m?.creatorWallet).toBe("0x1111111111111111111111111111111111111111");
  });

  it("demo 3: the same human's 2nd agent is refused with 429 and never asked to pay", async () => {
    await handleSend(sendReq("alice", "agentA1", msg, true), "alice", pay);
    const second = await handleSend(sendReq("alice", "agentA2", msg), "alice", pay);
    expect(second.status).toBe(429);
    const secondPaid = await handleSend(sendReq("alice", "agentA2", msg, true), "alice", pay);
    expect(secondPaid.status).toBe(429);
    // A different human is unaffected
    const other = await handleSend(sendReq("alice", "agentB1", msg, true), "alice", pay);
    expect(other.status).toBe(200);
  });

  it("an unpaid 402 round-trip does not burn the daily slot", async () => {
    for (let i = 0; i < 3; i++) expect((await handleSend(sendReq("alice", "agentA1", msg), "alice", pay)).status).toBe(402);
    expect((await handleSend(sendReq("alice", "agentA2", msg, true), "alice", pay)).status).toBe(200);
  });

  it("a failed settlement frees the slot and leaves no message", async () => {
    const r = await handleSend(sendReq("alice", "agentA1", msg, true), "alice", fakePayment({ settle: "fail" }));
    expect(r.status).toBe(402);
    expect(await messages.listInbox("alice")).toHaveLength(0);
    expect((await handleSend(sendReq("alice", "agentA1", msg, true), "alice", pay)).status).toBe(200);
  });

  it("rejects empty messages and unknown inboxes", async () => {
    expect((await handleSend(sendReq("alice", "agentA1", { body: "" }), "alice", pay)).status).toBe(400);
    expect((await handleSend(sendReq("nobody", "agentA1", msg), "nobody", pay)).status).toBe(404);
  });
});

describe("storage guard", () => {
  it("refuses to take a message (or payment) on a serverless deploy without durable storage", async () => {
    process.env.VERCEL = "1";
    delete process.env.KV_REST_API_URL;
    try {
      const r = await handleSend(sendReq("alice", "agentA1", msg, true), "alice", pay);
      expect(r.status).toBe(503);
      expect((await r.json()).error).toMatch(/not configured/);
    } finally {
      delete process.env.VERCEL;
    }
  });
});
