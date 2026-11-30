"use client";
import { useEffect, useRef, useState } from "react";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { pollRegistration, selfSignedFetch, startLinkedRegistration } from "@/lib/selfSign";
import { connectWallet, EXPLORER, hasWallet, isMiniPay, NETWORK, short, usdt, x402Signer, type Connected } from "@/lib/client/wallet";
import { isVerified, loadOrCreateAgent, saveAgentId } from "@/lib/client/agentKey";

type Profile = { handle: string; displayName: string; bio: string; priceUnits: string; refundAfterHours: number; asset: string };
type Agent = Awaited<ReturnType<typeof loadOrCreateAgent>>;
type Scan = { scanUrl: string; deepLink: string; sessionToken: string };

const MAX = 1000;

export default function SendFlow({ profile }: { profile: Profile }) {
  const [wallet, setWallet] = useState<Connected | null>(null);
  const [agent, setAgent] = useState<Agent | null>(null);
  const [verified, setVerified] = useState<string | null>(null); // agentId
  const [scan, setScan] = useState<Scan | null>(null);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ tx?: string } | null>(null);
  const [limit, setLimit] = useState<string | null>(null);
  const polling = useRef(false);

  // MiniPay connects silently; elsewhere we wait for a tap.
  useEffect(() => {
    if (isMiniPay()) void onConnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onConnect() {
    setError(null);
    setBusy("Connecting wallet…");
    try {
      const w = await connectWallet();
      setWallet(w);
      const a = await loadOrCreateAgent(w.address);
      setAgent(a);
      const st = await isVerified(a);
      if (st.verified) {
        setVerified(st.agentId);
        saveAgentId(w.address, st.agentId);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function onStartScan() {
    if (!wallet || !agent) return;
    setError(null);
    setBusy("Preparing Self…");
    try {
      const s = await startLinkedRegistration({ keys: agent, humanAddress: wallet.address, network: NETWORK });
      setScan({ scanUrl: s.scanUrl, deepLink: s.deepLink, sessionToken: s.sessionToken });
      void poll(s.sessionToken);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function poll(token: string) {
    if (polling.current) return;
    polling.current = true;
    let t = token;
    try {
      for (let i = 0; i < 360; i++) {
        await new Promise((r) => setTimeout(r, 5000));
        const r = await pollRegistration(t);
        t = r.sessionToken;
        if (r.stage === "completed") {
          const id = String(r.agentId ?? "");
          setVerified(id || "yes");
          if (wallet && id) saveAgentId(wallet.address, id);
          setScan(null);
          return;
        }
        if (r.stage === "expired") {
          setScan(null);
          setError("The Self request expired. Start again.");
          return;
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      polling.current = false;
    }
  }

  async function onSend() {
    if (!wallet || !agent) return;
    setError(null);
    setBusy("Waiting for your signature…");
    try {
      const client = new x402Client();
      client.setSpendControls({ maxAmountPerPayment: "$5" });
      client.register("eip155:*", new ExactEvmScheme(x402Signer(wallet) as never));
      const pay = wrapFetchWithPayment(selfSignedFetch(agent), client);
      const res = await pay(`/api/inbox/${profile.handle}/send`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body, replyTo: replyTo || undefined }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 200) setSent({ tx: j.paymentTx });
      else if (res.status === 429) setLimit(j.resetsAt ?? null);
      else if (res.status === 401) {
        setVerified(null);
        setError(j.error ?? "Self could not confirm you yet. Scan again.");
      } else setError(j.error ?? `Something went wrong (${res.status})`);
    } catch (e) {
      const m = (e as Error).message;
      setError(/rejected|denied/i.test(m) ? "You cancelled the signature." : m);
    } finally {
      setBusy(null);
    }
  }

  const price = usdt(profile.priceUnits);
  const step = !wallet ? 1 : !verified ? 2 : 3;

  if (sent) {
    return (
      <div className="card sent">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/sent.png" alt="" />
        <span className="stamp big">✓ Delivered by a human</span>
        <h2 style={{ marginTop: 16 }}>Sent to {profile.displayName}</h2>
        <p className="muted">
          You paid {price} USD₮ from {short(wallet?.address)}. If it is not read within {profile.refundAfterHours} hours, the HumanInbox agent refunds you.
        </p>
        {sent.tx && (
          <a className="btn ghost" href={`${EXPLORER}/tx/${sent.tx}`} target="_blank" rel="noreferrer">
            View payment on Celo
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="card">
      <ol className="steps">
        <li className={`step ${step > 1 ? "done" : ""}`}>
          <span className="num">1</span>
          <div>
            <h3>Your wallet</h3>
            {wallet ? (
              <p className="small muted">
                Paying from <span className="mono">{short(wallet.address)}</span>
              </p>
            ) : (
              <>
                <p className="small muted">You pay the {price} USD₮ yourself. Nobody tops you up.</p>
                <button onClick={onConnect} disabled={!!busy}>
                  {hasWallet() ? "Connect wallet" : "Open in MiniPay or a wallet browser"}
                </button>
              </>
            )}
          </div>
        </li>

        <li className={`step ${step > 2 ? "done" : step < 2 ? "idle" : ""}`}>
          <span className="num">2</span>
          <div>
            <h3>Prove you are a person</h3>
            {verified ? (
              <p className="small">
                <span className="chip ok">Verified with Self{verified !== "yes" ? ` · agent #${verified}` : ""}</span>
              </p>
            ) : step === 2 ? (
              scan ? (
                <>
                  <p className="small muted">Scan with the Self app. Your passport stays on your phone; this page only learns that you are a unique human.</p>
                  <div className="qr-frame">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img className="qr" src={scan.scanUrl} alt="Self QR code" />
                  </div>
                  <a className="btn ghost" href={scan.deepLink}>
                    Open the Self app
                  </a>
                  <p className="small muted" style={{ marginTop: 8 }}>Waiting for Self…</p>
                </>
              ) : (
                <>
                  <p className="small muted">One scan with the Self app. A key is created in this browser and linked to your wallet.</p>
                  <button onClick={onStartScan} disabled={!!busy}>Verify with Self</button>
                </>
              )
            ) : (
              <p className="small muted">One scan with the Self app.</p>
            )}
          </div>
        </li>

        <li className={`step ${step < 3 ? "idle" : ""}`}>
          <span className="num">3</span>
          <div>
            <h3>Write and pay {price} USD₮</h3>
            {step === 3 && !limit && (
              <>
                <textarea
                  value={body}
                  maxLength={MAX}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={`Say why ${profile.displayName} should read this. You get one message a day.`}
                />
                <div className="counter">
                  {body.length}/{MAX}
                </div>
                <label htmlFor="reply">How to reply to you (optional)</label>
                <input id="reply" value={replyTo} maxLength={120} onChange={(e) => setReplyTo(e.target.value)} placeholder="email, @handle, or leave empty" />
                <div style={{ height: 12 }} />
                <button onClick={onSend} disabled={!!busy || body.trim().length === 0}>
                  Send for {price} USD₮
                </button>
                <p className="small muted" style={{ marginTop: 8 }}>
                  You sign a USD₮ transfer, no gas needed. Refunded if unread after {profile.refundAfterHours} h.
                </p>
              </>
            )}
            {limit && (
              <div className="notice bad">
                You already sent your one message today (this counts all of your agents). Try again after{" "}
                {new Date(limit).toLocaleString()}.
              </div>
            )}
          </div>
        </li>
      </ol>
      {busy && <div className="notice info">{busy}</div>}
      {error && <div className="notice bad">{error}</div>}
    </div>
  );
}
