/**
 * Register an Ed25519 Self agent linked to a human's wallet, from the terminal.
 * Used for demo step 3 (a second agent of the same person).
 *
 *   HUMAN_ADDRESS=0x... NAME=agent2 npm run self:register-sender
 *
 * Prints a QR link; scan it with the Self app (same passport as the first agent).
 * The key is saved to .self/<NAME>.json (never commit it).
 */
import "./_env";
import fs from "node:fs";
import { generateKeys, pollRegistration, startLinkedRegistration } from "../src/lib/selfSign";
import { network } from "../src/lib/config";

async function main() {
  const human = process.env.HUMAN_ADDRESS;
  const name = process.env.NAME ?? "agent";
  if (!human) throw new Error("HUMAN_ADDRESS (the person's own wallet) is required");
  const file = `.self/${name}.json`;
  fs.mkdirSync(".self", { recursive: true });
  const keys = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : await generateKeys();
  fs.writeFileSync(file, JSON.stringify(keys, null, 2), { mode: 0o600 });

  const s = await startLinkedRegistration({ keys, humanAddress: human, network: network() });
  console.log(`\nScan with the Self app:\n  QR:   ${s.scanUrl}\n  Link: ${s.deepLink}\n`);
  let token = s.sessionToken;
  for (;;) {
    await new Promise((r) => setTimeout(r, 5000));
    const r = await pollRegistration(token);
    token = r.sessionToken;
    process.stdout.write(`  ${r.stage}\r`);
    if (r.stage === "completed") {
      fs.writeFileSync(file, JSON.stringify({ ...keys, agentId: String(r.agentId) }, null, 2), { mode: 0o600 });
      console.log(`\nRegistered. Self agentId ${r.agentId}. Key in ${file}`);
      return;
    }
    if (r.stage === "expired") throw new Error("Session expired, run again");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
