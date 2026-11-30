# HumanInbox

**A link for your bio. Only people verified with Self can message you. Each person gets one message a day, and pays for it from their own wallet.**

Built for Celo *Agents Open for Business* · tracks: **Self Agent ID** + **Altana** · Celo mainnet (42220).

```
sender opens /yourname ─▶ Self scan (ed25519-linked, key stays in the browser, wallet = guardian)
                       ─▶ writes a message ─▶ pays 0.10 USD₮ over x402 from THEIR wallet
                       ─▶ message lands in your inbox
HumanInbox agent (Altana wallet, capped session key):
   creator reads it   ─▶ execute: USD₮.transfer → creator
   unread after 72 h  ─▶ execute: USD₮.transfer → sender (refund)
   session revoked    ─▶ agent stops
```

## Rules

| Who | Result |
|---|---|
| Bot or AI agent with no Self proof | **401**, before quota or payment |
| Verified human, first message today | **402** → pays from own wallet → **200**, delivered |
| Same human, any other agent, same UTC day | **429**, never asked to pay |
| Facilitator down | **503**, "you were not charged" |
| Deployed without durable storage (no KV) | **503**, nothing saved, nobody charged |

The limit is keyed on the human's **Self nullifier**, not on the agent, so all of one person's agents share a single message per day.

## Where each requirement lives

| Requirement | Where |
|---|---|
| **Self proof checked before serving / paying / limiting** | `src/lib/send.ts:37` calls `verifySelfAgent()`, before the quota (`:54`) and the x402 payment (`:69`); the check is `SelfAgentVerifier.verify()` at **`src/lib/self.ts:70`** (registry `0xaC3DF9AB…5944`, Self provider required, sybil limit 10 so `nullifier` is returned) |
| Per-human limit shared by all of that human's agents | `src/lib/send.ts:54` → `src/lib/quota.ts` (atomic `SET NX` per nullifier per UTC day, released if the payment never settles) |
| x402 via Celo's facilitator, PayTo | `src/lib/x402.ts`: `https://api.x402.celo.org`, USD₮ `0x4806…3D5e`, `payTo = PAY_TO` (the Altana agent wallet, registered on Loops) |
| ERC-8021 before the first tx | Altana `createClient({ appCode })` in `src/lib/altana.ts` tags every `execute` as `altana,<code>`; `scripts/altana-setup.ts` refuses to run without `ATTRIBUTION_CODE`. The x402 route also declares the `builder-code` extension (applied once Celo's facilitator supports it) |
| ERC-8004 `register()` from the agent wallet | Altana SDK registers the wallet at `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` after its first action; `altana-setup.ts` falls back to `registerAgentIdentity()` and stores the `agentId` |
| Altana session key: cap + allowlist + expiry | `sessionPermissions()` in `src/lib/altana.ts`: `calls: [USDT.transfer]`, `spend: SESSION_CAP_USDT/day`, `expiry: SESSION_EXPIRY_HOURS` |
| Spending through `execute` (enforced on-chain) | `agentTick()` in `src/lib/altana.ts`: payouts and refunds are `client.execute({ session, calls: [transfer] })` |
| Revoke → agent stops | `scripts/altana-revoke.ts` → `agentTick()` checks `accountHasKey` before acting and stops for good |
| Proof page with tagged txs + outside users | `/proof` (`src/lib/proof.ts` decodes ERC-8021 with `@celo/attribution-tags` `verifyTx`; payers in `TEAM_ADDRESSES` are labelled "team", everyone else "outside") |

## Users & volume: where the numbers come from

Every number is read from the live app, not typed in by hand:

- **`/proof`** (and `/api/proof` as JSON) lists every x402 payment with its Celo tx hash, every Altana `execute` (payout/refund), the session grant/revoke, the ERC-8004 registration, and every blocked request (401/429).
- **Outside users** are payers whose wallet is **not** in `TEAM_ADDRESSES` (team members and anyone who funded test wallets). `/proof` labels each payer *team* or *outside* and counts outside payers and their volume separately.
- **Verified humans** = distinct Self nullifier hashes among delivered messages. Raw nullifiers are never stored.
- **Setup status** at the top of `/proof` shows which parts are configured on the deployment (storage, ERC-8021 code, x402 key, PayTo, Self agentId, Altana session).

At submission time, copy the counts from `/proof` here with the date, e.g. `As of 2026-12-06 09:00 UTC: N outside payers, M payments, X USD₮`.

## Setup (order matters)

```bash
npm install
cp .env.example .env.local     # fill it in, see below
npm test                       # 17 tests, includes a real x402 + Self-signing end-to-end
```

1. **Enroll on Loops first** and get the ERC-8021 code. Put it in `ATTRIBUTION_CODE`. Nothing should go on-chain before this.
2. **x402 key:** go to https://x402.celo.org, connect a wallet, click *Create API key*, and set it as `X402_API_KEY` (server env only).
3. **Altana agent wallet + session:**
   ```bash
   ALTANA_ADMIN_PRIVATE_KEY=0x... npm run altana:setup
   ```
   This prints the agent wallet address and a new session key. Set `PAY_TO=<agent wallet>` and `ALTANA_SESSION_PRIVATE_KEY=<session key>`, and register `PAY_TO` on Loops.
   The wallet needs a little CELO or USD₮ for relay fees (fees are paid in USD₮ by default and count toward the same daily cap).
4. **Self Agent ID for the team agent** (the `agentId` to submit):
   ```bash
   npx -p @selfxyz/agent-sdk self-agent register init --mode linked --human-address <YOUR_WALLET> --network mainnet --out .self/team.json
   npx -p @selfxyz/agent-sdk self-agent register open --session .self/team.json
   npx -p @selfxyz/agent-sdk self-agent register wait --session .self/team.json
   ```
   Put the id in `SELF_TEAM_AGENT_ID`.
5. **Storage:** create an Upstash Redis database (or Vercel KV) and set `KV_REST_API_URL` / `KV_REST_API_TOKEN`. Locally the app falls back to `.data/store.json`; on Vercel without KV every write is refused with 503 (so nothing is silently lost).
6. **Deploy** to Vercel with the same env. Run the agent with `npm run agent` (it ticks every 20 s and exits when revoked). Vercel Cron also calls `/api/agent/tick` once a day as a backstop.

## 4-minute demo

| # | Show | How |
|---|---|---|
| 1 | Unverified bot/agent blocked | `BASE_URL=… HANDLE=alice npm run demo:unverified` → two **401** responses; `/proof` shows "Blocked: not a verified human" |
| 2 | Verified human sends and pays from own wallet | On a phone in MiniPay: open `/alice`, scan Self, write, pay → "Delivered", with a Celoscan link |
| 3 | Same human, 2nd agent → refused | `HUMAN_ADDRESS=<same wallet> NAME=agent2 npm run self:register-sender` (same passport), then `AGENT=.self/agent2.json SENDER_PRIVATE_KEY=… npm run demo:send` → **429**, no charge |
| 4 | Agent spends via `execute` inside the cap | Creator opens `/inbox` and clicks the message → the agent pays the creator; `/proof` shows "Agent execute: payout" with the `altana,<code>` tag |
| 5 | Revoke → agent stops | `npm run altana:revoke` → revoke tx, then the tick prints `stopped`; `/proof` shows the status as stopped |
| 6 | Proof page | `/proof`: tagged txs, outside payers, ERC-8004 id, Self agent id |

## Not verified yet (check on mainnet before 03/12)

- Whether MiniPay's in-app browser supports `eth_signTypedData_v4` for the EIP-3009 authorization. If it doesn't, senders use another wallet browser.
- Whether Altana's grant/revoke txs carry the ERC-8021 tag (`execute` does). `/proof` decodes and shows what each tx actually carries.
- Whether Celo's facilitator accepts ERC-1271 signatures from an Altana wallet. HumanInbox doesn't depend on this: senders pay from EOAs, and the agent only *receives* x402.
- Whether Self's `ed25519-linked` registration works from a phone browser end to end (QR → app → `completed`). The terminal path (`self:register-sender`) uses the same API.

## Stack

Next.js 16 · `@selfxyz/agent-sdk` · `@altananetwork/sdk` · `@x402/{core,evm,fetch,next}` · `@celo/attribution-tags` · viem · Upstash Redis.
