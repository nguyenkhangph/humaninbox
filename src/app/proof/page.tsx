import { buildProof } from "@/lib/proof";
import { unitsToUsdt } from "@/lib/config";

export const dynamic = "force-dynamic";
export const metadata = { title: "Proof · HumanInbox" };

const KIND: Record<string, string> = {
  x402_payment: "x402 payment (sender → PayTo)",
  execute_payout: "Agent execute: payout to creator",
  execute_refund: "Agent execute: refund to sender",
  session_grant: "Altana session granted",
  session_revoke: "Altana session revoked",
  agent_stopped: "Agent stopped",
  erc8004_register: "ERC-8004 register()",
  blocked_unverified: "Blocked: not a verified human (401)",
  blocked_quota: "Blocked: daily limit, same human (429)",
};

function short(s?: string | null, n = 6) {
  return s ? `${s.slice(0, 2 + n)}…${s.slice(-4)}` : "—";
}

export default async function ProofPage() {
  const p = await buildProof();
  const tx = (h?: string | null) => (h ? <a className="mono" href={`${p.explorer}/tx/${h}`} target="_blank" rel="noreferrer">{short(h)}</a> : "—");
  const addr = (a?: string | null) => (a ? <a className="mono" href={`${p.explorer}/address/${a}`} target="_blank" rel="noreferrer">{short(a)}</a> : "—");
  return (
    <main className="wide">
      <span className="kicker">On-chain, checkable</span>
      <h1>Proof</h1>
      <p className="muted">Everything below is read from the app ledger and checked against Celo {p.network} (chain {p.chainId}). ERC-8021 tags are decoded from each transaction&apos;s calldata.</p>

      <div className="card">
        <h2>Setup status</h2>
        <p className="small muted">What is configured on this deployment right now. Nothing below is filled in by hand.</p>
        <table><tbody>
          {p.setup.map((x) => (
            <tr key={x.key}>
              <th style={{ width: "42%" }}>{x.label}</th>
              <td><span className={`chip ${x.ok ? "ok" : "bad"}`}>{x.ok ? "ready" : "missing"}</span> <span className="small mono">{x.detail}</span></td>
            </tr>
          ))}
        </tbody></table>
      </div>

      <div className="stats">
        <div className="stat"><b>{p.stats.externalPayers}</b><span>outside payers (not team / funder)</span></div>
        <div className="stat"><b>{p.stats.externalPayments}</b><span>payments from outside wallets</span></div>
        <div className="stat"><b>{unitsToUsdt(p.stats.externalVolumeUnits)}</b><span>USD₮ from outside wallets</span></div>
        <div className="stat"><b>{p.stats.verifiedHumans}</b><span>distinct verified humans</span></div>
        <div className="stat"><b>{p.stats.blockedUnverified}</b><span>unverified agents blocked</span></div>
        <div className="stat"><b>{p.stats.blockedQuota}</b><span>2nd-agent sends refused</span></div>
      </div>

      <div className="card">
        <h2>Identities</h2>
        <table><tbody>
          <tr><th>ERC-8021 code</th><td className="mono">{p.attributionCode ?? "not set"}</td></tr>
          <tr><th>x402 PayTo</th><td>{p.payTo ? <>{addr(p.payTo)} <span className="small muted">(x402 settlements carry no ERC-8021 tag yet; they are attributed through this PayTo address)</span></> : <span className="muted">not configured</span>}</td></tr>
          <tr><th>Agent wallet (Altana)</th><td>{addr(p.agent.walletAddress)}</td></tr>
          <tr><th>ERC-8004</th><td>{p.agent.erc8004AgentId ? <>agentId <b>{p.agent.erc8004AgentId}</b> in </> : null}{addr(p.erc8004Registry)}</td></tr>
          <tr><th>Self Agent ID</th><td>{p.selfTeamAgentId ? <>agentId <b>{p.selfTeamAgentId}</b></> : "—"}</td></tr>
          <tr><th>Session</th><td>grant {tx(p.agent.grantTx)} · revoke {tx(p.agent.revokeTx)}</td></tr>
          <tr><th>Agent status</th><td><span className={`chip ${p.agent.status === "running" ? "ok" : "bad"}`}>{p.agent.status}</span>{p.agent.stoppedReason ? <span className="small muted"> {p.agent.stoppedReason}</span> : null}</td></tr>
        </tbody></table>
      </div>

      <div className="card">
        <h2>Ledger</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>What</th><th>Tx</th><th>From</th><th>Amount</th><th>ERC-8021</th></tr></thead>
            <tbody>
              {p.events.map((e) => (
                <tr key={e.id}>
                  <td className="small">{new Date(e.at).toISOString().replace("T", " ").slice(0, 16)}</td>
                  <td>{KIND[e.kind] ?? e.kind}{e.handle ? <span className="small muted"> @{e.handle}</span> : null}</td>
                  <td>{tx(e.txHash)}</td>
                  <td>{e.from ? <>{addr(e.from)} {e.payerIsTeam === false && e.kind === "x402_payment" ? <span className="chip ok">outside</span> : e.payerIsTeam ? <span className="chip">team</span> : null}</> : "—"}</td>
                  <td className="small">{e.amountUnits ? `${unitsToUsdt(e.amountUnits)} USD₮` : ""}</td>
                  <td className="small mono">{e.tag === undefined ? "" : e.tag === null ? "…" : e.tag.codes.length ? e.tag.codes.join(", ") : e.kind === "x402_payment" ? "PayTo" : "none"}</td>
                </tr>
              ))}
              {p.events.length === 0 && <tr><td colSpan={6} className="muted">No activity yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
