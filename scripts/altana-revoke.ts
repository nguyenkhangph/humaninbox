/**
 * Demo step 5: revoke the agent's session in one transaction, then show the
 * agent refuses to act.  npm run altana:revoke
 */
import "./_env";
import { signerFromPrivateKey } from "@altananetwork/sdk";
import type { Hex } from "viem";
import { agentTick, altanaClient, loadSession } from "../src/lib/altana";
import { agentState, ledger } from "../src/lib/store/repo";

async function main() {
  const adminKey = process.env.ALTANA_ADMIN_PRIVATE_KEY as Hex | undefined;
  if (!adminKey) throw new Error("ALTANA_ADMIN_PRIVATE_KEY is required");
  const session = await loadSession();
  if (!session) throw new Error("No session in the store. Run altana:setup first.");
  const client = altanaClient();
  const res = await client.revokeSession({ wallet: { address: session.walletAddress }, signer: signerFromPrivateKey(adminKey), session });
  console.log("revoke:", res.status, res.transactionHash);
  await agentState.patch({ revokeTx: res.transactionHash });
  await ledger.add({ kind: "session_revoke", txHash: res.transactionHash, from: session.walletAddress });

  console.log("Running one agent tick after the revoke…");
  const tick = await agentTick();
  console.log(tick);
  if (tick.status !== "stopped") process.exitCode = 2;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
