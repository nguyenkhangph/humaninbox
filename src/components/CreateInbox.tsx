"use client";
import { useState } from "react";
import { connectWallet, signAuth, type Connected } from "@/lib/client/wallet";
import { authMessage } from "@/lib/authMessage";

export default function CreateInbox() {
  const [wallet, setWallet] = useState<Connected | null>(null);
  const [handle, setHandle] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [price, setPrice] = useState("0.10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function connect() {
    setError(null);
    try {
      const w = await connectWallet();
      setWallet(w);
      const r = await fetch(`/api/creator?wallet=${w.address}`).then((x) => x.json());
      if (r.creator) {
        setHandle(r.creator.handle);
        setDisplayName(r.creator.displayName);
        setBio(r.creator.bio);
        setPrice((Number(r.creator.priceUnits) / 1e6).toFixed(2));
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function save() {
    if (!wallet) return;
    setBusy(true);
    setError(null);
    try {
      const h = handle.trim().toLowerCase();
      const auth = await signAuth(wallet, authMessage("save-inbox", h));
      const r = await fetch("/api/creator", {
        method: "POST",
        headers: { "content-type": "application/json", "x-hi-auth": auth },
        body: JSON.stringify({ handle: h, displayName, bio, priceUsdt: price }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not save");
      setDone(`${location.origin}/${h}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="card">
        <h2>Your link is live</h2>
        <p className="muted">Put it in your bio. Read messages at <a href="/inbox">My inbox</a>.</p>
        <div className="row">
          <input readOnly value={done} onFocus={(e) => e.currentTarget.select()} />
          <button className="inline" onClick={() => navigator.clipboard?.writeText(done)}>Copy</button>
        </div>
        <div style={{ height: 10 }} />
        <a className="btn ghost" href={done}>Open my page</a>
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Make your link</h2>
      {!wallet ? (
        <>
          <p className="muted small">Your wallet is your login. Fees for messages you read are paid to it.</p>
          <button onClick={connect}>Connect wallet</button>
        </>
      ) : (
        <>
          <label htmlFor="h">Handle</label>
          <input id="h" value={handle} onChange={(e) => setHandle(e.target.value.toLowerCase())} placeholder="yourname" maxLength={24} />
          <label htmlFor="n">Display name</label>
          <input id="n" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your Name" maxLength={60} />
          <label htmlFor="b">One line about you (optional)</label>
          <input id="b" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={200} />
          <label htmlFor="p">Price per message (USD₮)</label>
          <input id="p" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          <div style={{ height: 14 }} />
          <button onClick={save} disabled={busy || !handle || !displayName}>
            {busy ? "Sign in your wallet…" : "Create my inbox"}
          </button>
        </>
      )}
      {error && <div className="notice bad">{error}</div>}
    </div>
  );
}
