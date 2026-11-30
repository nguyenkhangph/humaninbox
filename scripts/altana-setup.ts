/**
 * One-time: create the HumanInbox agent wallet on Altana (Celo), grant the
 * agent a session key, and register its ERC-8004 identity.
 *
 *   ATTRIBUTION_CODE=celo_xxx ALTANA_ADMIN_PRIVATE_KEY=0x... npm run altana:setup
 *
 * Order matters for the hackathon: ERC-8021 must be on the FIRST transaction,
 * so this refuses to run without ATTRIBUTION_CODE.
 */
import "./_env";
import { serializeSession, signerFromPrivateKey } from "@altananetwork/sdk";
import { generatePrivateKey } from "viem/accounts";
import type { Hex } from "viem";
import { altanaClient, altanaNetwork, sessionPermissions } from "../src/lib/altana";
import { assertAttributionCode, chain, settings, unitsToUsdt } from "../src/lib/config";
import { agentState, ledger } from "../src/lib/store/repo";

async function main() {
  const code = assertAttributionCode(settings.attributionCode());
  const adminKey = process.env.ALTANA_ADMIN_PRIVATE_KEY as Hex | undefined;
  if (!adminKey) throw new Error("ALTANA_ADMIN_PRIVATE_KEY is required");

  const client = altanaClient();
  const admin = signerFromPrivateKey(adminKey);
  const wallet = await client.createWallet({ signer: admin });
  console.log(`Agent wallet (Altana, ${altanaNetwork().chainId}): ${wallet.address}`);
  console.log(`ERC-8021 tag on every execute: altana,${code}`);
  if (settings.payTo() && settings.payTo()!.toLowerCase() !== wallet.address.toLowerCase()) {
    console.warn(`! PAY_TO (${settings.payTo()}) is not the agent wallet. Set PAY_TO=${wallet.address} so x402 fees land where the agent can refund/pay out.`);
  }

  let sessionKey = process.env.ALTANA_SESSION_PRIVATE_KEY as Hex | undefined;
  if (!sessionKey) {
    sessionKey = generatePrivateKey();
    console.log(`\nNew session key. Save it as ALTANA_SESSION_PRIVATE_KEY (server env only):\n${sessionKey}\n`);
  }

  const permissions = sessionPermissions();
  const expiry = Math.floor(Date.now() / 1000) + settings.sessionExpiryHours() * 3600;
  console.log("Granting session:", {
    allowlist: "USDT.transfer(address,uint256) only",
    cap: `${unitsToUsdt(settings.sessionCapUnits())} USDT / day`,
    expiry: new Date(expiry * 1000).toISOString(),
  });

  const feeToken = (process.env.ALTANA_FEE_TOKEN as Hex | undefined) ?? chain().usdt;
  const grant = await client.grantSession({
    wallet,
    signer: admin,
    sessionSigner: signerFromPrivateKey(sessionKey),
    permissions,
    expiry,
    feeToken,
    onStatus: (s) => console.log("  grant:", s),
  });
  if (grant.status !== "granted") {
    console.error(JSON.stringify(grant.legs, null, 2));
    throw new Error("grantSession failed (see legs above)");
  }
  console.log(`Session granted. tx ${grant.transactionHash}`);

  await agentState.set({
    status: "running",
    walletAddress: wallet.address,
    session: serializeSession(grant),
    sessionKeyId: grant.keyId,
    grantTx: grant.transactionHash,
  });
  await ledger.add({ kind: "session_grant", txHash: grant.transactionHash, from: wallet.address, note: `cap ${unitsToUsdt(settings.sessionCapUnits())} USDT/day, USDT.transfer only` });

  // ERC-8004: the SDK registers new wallets after their first admin action.
  let identity = grant.agentIdentities?.find((o) => o.status === "registered");
  if (!identity) {
    const out = await client.registerAgentIdentity({ wallet, signer: admin, feeToken });
    console.log("ERC-8004:", out);
    if (out.status === "registered") identity = out;
  }
  if (identity && identity.status === "registered") {
    await agentState.patch({ erc8004AgentId: identity.agentId });
    await ledger.add({ kind: "erc8004_register", txHash: identity.transactionHash, from: wallet.address, note: `agentId ${identity.agentId} in ${identity.registry}` });
    console.log(`ERC-8004 agentId ${identity.agentId} (registry ${identity.registry})`);
  } else {
    console.log("ERC-8004 identity: already registered or skipped. Check https://8004scan.io for the wallet.");
  }
  console.log("\nDone. Next: npm run agent   (or let Vercel Cron hit /api/agent/tick)");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
