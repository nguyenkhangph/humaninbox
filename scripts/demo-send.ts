/**
 * Demo steps 2 and 3 from a terminal (the web page does the same thing):
 *   AGENT=.self/agent1.json SENDER_PRIVATE_KEY=0x... HANDLE=alice npm run demo:send
 * Run it again with AGENT=.self/agent2.json (same human): 429, never charged.
 *
 * SENDER_PRIVATE_KEY is the person's own wallet: it pays the x402 fee.
 */
import "./_env";
import fs from "node:fs";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { selfSignedFetch } from "../src/lib/selfSign";
import { chain } from "../src/lib/config";

const base = process.env.BASE_URL ?? "http://localhost:3000";
const handle = process.env.HANDLE ?? "alice";

async function main() {
  const keys = JSON.parse(fs.readFileSync(process.env.AGENT ?? ".self/agent1.json", "utf8"));
  const pk = process.env.SENDER_PRIVATE_KEY as Hex | undefined;
  if (!pk) throw new Error("SENDER_PRIVATE_KEY (the sender's own wallet) is required");
  const account = privateKeyToAccount(pk);
  const client = new x402Client();
  client.setSpendControls({ allowedAssets: [{ network: chain().caip2, asset: chain().usdt, maxAmountPerPayment: "5000000" }], maxAmountPerPayment: "$5" });
  client.register("eip155:*", new ExactEvmScheme(account, { rpcUrl: chain().rpcUrl }));
  const pay = wrapFetchWithPayment(selfSignedFetch(keys), client);

  const res = await pay(`${base}/api/inbox/${handle}/send`, {
    method: "POST",
    body: JSON.stringify({ body: process.env.MESSAGE ?? `Hello from ${account.address.slice(0, 8)}, sent by Self agent #${keys.agentId ?? "?"}` }),
  });
  console.log(`agent #${keys.agentId ?? "?"} paying from ${account.address} ->`, res.status, await res.text());
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
