"use client";
import { useState } from "react";
import { connectWallet, EXPLORER, short, signAuth, usdt, type Connected } from "@/lib/client/wallet";
import { authMessage } from "@/lib/authMessage";
import Scene from "@/components/Scene";

type Row = {
  id: string; body: string; replyTo?: string; senderWallet: string; agentId: string; human: string;
  priceUnits: string; createdAt: number; status: string; paymentTx?: string; settleTx?: string;
};

const LABEL: Record<string, string> = {
  delivered: "New", read: "Read · payout queued", paid_out: "Paid to you", refund_due: "Refund queued", refunded: "Refunded to sender",
};

export default function InboxPage() {
  const [wallet, setWallet] = useState<Connected | null>(null);
  const [handle, setHandle] = useState<string | null>(null);
  const [auth, setAuth] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function open() {
    setError(null);
    setBusy(true);
    try {
      const w = await connectWallet();
      setWallet(w);
      const { creator } = await fetch(`/api/creator?wallet=${w.address}`).then((r) => r.json());
      if (!creator) throw new Error("This wallet has no inbox yet. Create one on the home page.");
      setHandle(creator.handle);
      const a = await signAuth(w, authMessage("read-inbox", creator.handle));
      setAuth(a);
      await load(creator.handle, a);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function load(h: string, a: string) {
    const r = await fetch(`/api/creator/${h}/messages`, { headers: { "x-hi-auth": a } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? "Could not load inbox");
    setRows(j.messages);
  }

  async function markRead(id: string) {
    if (!handle || !auth) return;
    const r = await fetch(`/api/creator/${handle}/messages/${id}`, { method: "POST", headers: { "x-hi-auth": auth } });
    if (r.status === 401) return setError("Your sign-in expired. Reload and open the inbox again.");
    setRows((rs) => rs?.map((m) => (m.id === id ? { ...m, status: m.status === "delivered" ? "read" : m.status } : m)) ?? null);
  }

  return (
    <main>
      <Scene variant="ambient" />
      <h1 className="reveal">My inbox</h1>
      {!rows ? (
        <div className="card">
          <p className="muted">Sign with the wallet that owns your handle. Nothing is sent on-chain.</p>
          <button onClick={open} disabled={busy}>{busy ? "Check your wallet…" : "Open inbox"}</button>
          {error && <div className="notice bad">{error}</div>}
        </div>
      ) : (
        <>
          <p className="muted">
            @{handle} · <span className="mono">{short(wallet?.address)}</span> · share <a href={`/${handle}`}>/{handle}</a>
          </p>
          {error && <div className="notice bad">{error}</div>}
          {rows.length === 0 && <div className="card muted">No messages yet. Put your link in your bio.</div>}
          {rows.map((m) => (
            <div key={m.id} className={`letter ${m.status === "delivered" ? "unread" : ""}`}>
              <div className="meta">
                <span>
                  <span className="stamp">✓ Human</span> &nbsp;person {m.human} · agent #{m.agentId}
                </span>
                <span>{new Date(m.createdAt).toLocaleString()}</span>
              </div>
              {m.status === "delivered" ? (
                <button className="ghost" onClick={() => markRead(m.id)}>Open message · earn {usdt(m.priceUnits)} USD₮</button>
              ) : (
                <div className="body">{m.body}</div>
              )}
              <div className="meta" style={{ marginTop: 8, marginBottom: 0 }}>
                <span>
                  {LABEL[m.status] ?? m.status}
                  {m.replyTo && m.status !== "delivered" ? ` · reply: ${m.replyTo}` : ""}
                </span>
                <span>
                  {m.paymentTx && <a href={`${EXPLORER}/tx/${m.paymentTx}`} target="_blank" rel="noreferrer">payment</a>}
                  {m.settleTx && <> · <a href={`${EXPLORER}/tx/${m.settleTx}`} target="_blank" rel="noreferrer">{m.status === "refunded" ? "refund" : "payout"}</a></>}
                </span>
              </div>
            </div>
          ))}
        </>
      )}
    </main>
  );
}
