/**
 * Demo step 1: a bot with no Self proof, and an AI agent with a key that was
 * never verified, both try to message a creator. Both get 401 and are never
 * asked to pay.   BASE_URL=https://... HANDLE=alice npm run demo:unverified
 */
import "./_env";
import { generateKeys, selfSignedFetch } from "../src/lib/selfSign";

const base = process.env.BASE_URL ?? "http://localhost:3000";
const handle = process.env.HANDLE ?? "alice";
const url = `${base}/api/inbox/${handle}/send`;
const body = JSON.stringify({ body: "Buy followers now!!!" });

async function main() {
  const plain = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
  console.log("bot without Self signature   ->", plain.status, await plain.text());
  const unknownAgent = selfSignedFetch(await generateKeys());
  const signed = await unknownAgent(url, { method: "POST", body });
  console.log("agent with unverified key    ->", signed.status, await signed.text());
}

main();
