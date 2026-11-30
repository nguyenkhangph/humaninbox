import CreateInbox from "@/components/CreateInbox";
import Scene from "@/components/Scene";
import { liveFeed } from "@/lib/proof";

export const revalidate = 30;

/** Shown only while the ledger is empty: what the gate does, not fake activity. */
const RULES: [string, string][] = [
  ["r", "✕ 401  no Self proof → blocked before any payment"],
  ["r", "✕ 429  same human, 2nd agent → refused, never charged"],
  ["y", "402  verified human → pays from own wallet over x402"],
  ["g", "✓ 200  message delivered, 1 per human per day"],
  ["g", "✓ read → fee paid out to the creator via execute"],
  ["y", "↺ unread 72 h → sender refunded via execute"],
];

const LABEL: Record<string, [string, string]> = {
  x402_payment: ["g", "✓ 200  paid + delivered"],
  blocked_unverified: ["r", "✕ 401  unverified agent blocked"],
  blocked_quota: ["r", "✕ 429  same human, 2nd agent"],
  execute_payout: ["g", "✓ payout → creator via execute"],
  execute_refund: ["y", "↺ refund → sender via execute"],
  session_grant: ["y", "⛓ Altana session granted"],
  session_revoke: ["y", "⛓ session revoked"],
  agent_stopped: ["y", "■ agent stopped"],
  erc8004_register: ["g", "✓ ERC-8004 identity registered"],
};

function ago(at: number) {
  const s = Math.max(1, Math.round((Date.now() - at) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

const FEATURES = [
  {
    img: "/assets/feature-self.png",
    code: "401",
    title: "Self check first",
    body: "Every request is signed by a Self Agent ID agent and checked on Celo before anything else runs. No proof, no service.",
  },
  {
    img: "/assets/feature-limit.png",
    code: "429",
    title: "One human, one message a day",
    body: "Counted per person, not per agent. A second agent of the same person is refused and never charged.",
  },
  {
    img: "/assets/feature-pay.png",
    code: "x402",
    title: "The sender pays",
    body: "A small USD₮ fee from the sender's own wallet, settled by Celo's x402 facilitator. No gas, no sign-up.",
  },
  {
    img: "/assets/feature-leash.png",
    code: "execute",
    title: "An agent on a leash",
    body: "An Altana agent pays you when you read, refunds the sender when you don't. Daily cap, allowlist, expiry, revocable in one tx.",
  },
];

export default async function Home() {
  const feed = await liveFeed(12);
  const real = feed.events
    .filter((e) => LABEL[e.kind])
    .map((e) => [LABEL[e.kind][0], `${LABEL[e.kind][1]}${e.handle ? ` · @${e.handle}` : ""} · ${ago(e.at)}${e.txHash ? ` · ${e.txHash.slice(0, 10)}…` : ""}`] as [string, string]);
  const items = real.length ? real : RULES;
  const loop = [...items, ...items, ...(items.length < 4 ? items : [])];
  const host = (process.env.PUBLIC_BASE_URL ?? "https://humaninbox.vercel.app").replace(/^https?:\/\//, "").replace(/\/$/, "");
  return (
    <main className="full">
      <section className="hero">
        <Scene variant="hero" />
        <div className="hero-inner">
          <div className="hero-copy">
            <span className="eyebrow reveal">
              <span className="dot" /> {feed.live ? "Live on Celo mainnet" : "Built for Celo mainnet"}
            </span>
            <h1 className="reveal" style={{ ["--d" as string]: "80ms" }}>
              A DM link only <span className="hl">real people</span> can <span className="stroke">use.</span>
            </h1>
            <p className="lede reveal" style={{ ["--d" as string]: "160ms" }}>
              Put it in your bio. Strangers prove they are a unique human with one Self scan, send one message a day at most, and pay you a small
              fee from their own wallet. Bots and unverified AI agents bounce off the gate.
            </p>
            <div className="ctas reveal" style={{ ["--d" as string]: "240ms" }}>
              <a className="btn" href="#create">Create my link →</a>
              <a className="btn ghost" href="/proof">See the on-chain proof</a>
            </div>
            <div className="legend reveal" style={{ ["--d" as string]: "320ms" }}>
              <span><i style={{ background: "#f5f2ea" }} />verified human: passes, gets sealed</span>
              <span><i style={{ background: "#5b5a57" }} />bot or agent: dissolves at the gate</span>
            </div>
          </div>
        </div>
      </section>

      <div className="ticker" aria-label={real.length ? "Latest on-chain activity" : "How the gate responds"}>
        <span className="ticker-tag">{real.length ? "Live ledger" : "The rules"}</span>
        <div className="ticker-track">
          {loop.map(([c, t], i) => (
            <span key={i} className={c}>{t}</span>
          ))}
        </div>
      </div>

      <section className="section">
        <div className="container">
          <div className="section-head reveal">
            <span className="kicker">How the gate works</span>
            <h2>Proof of human comes first. Everything else comes after.</h2>
            <p className="muted">The order is the product: verify, then limit, then charge, then deliver. A request that fails a step never reaches the next one.</p>
          </div>
          <div className="feature-grid">
            {FEATURES.map((f, i) => (
              <article key={f.title} className="feature reveal" data-tilt style={{ ["--d" as string]: `${i * 90}ms` }}>
                <span className="code">{f.code}</span>
                <div className="art">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.img} alt="" loading="lazy" />
                </div>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container split">
          <div className="shot reveal" data-tilt>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/product-inbox.png" alt="HumanInbox on a phone: a creator's inbox with verified-human messages" loading="lazy" />
          </div>
          <div className="reveal" style={{ ["--d" as string]: "120ms" }}>
            <span className="kicker">For the person receiving</span>
            <h2 style={{ fontSize: "clamp(1.8rem,3.6vw,2.6rem)" }}>Your inbox, minus the noise.</h2>
            <ul className="ticks">
              <li><span className="tick">✓</span><div><b>Every message is from a different, real person</b>Self proves uniqueness from a passport, without telling you who they are.</div></li>
              <li><span className="tick">✓</span><div><b>People think before they write</b>One message a day and a small fee filter out the mass blasts.</div></li>
              <li><span className="tick">✓</span><div><b>Open it, get paid</b>The fee is released to your wallet when you read the message. Ignore it and the sender gets their money back.</div></li>
            </ul>
          </div>
        </div>
      </section>

      <section className="section" id="create">
        <div className="container create-wrap">
          <div className="reveal">
            <span className="kicker">Get your link</span>
            <h2 style={{ fontSize: "clamp(1.9rem,4vw,3rem)" }}>Thirty seconds. Your wallet is the login.</h2>
            <p className="muted">Pick a handle and a price. Share <span className="mono" style={{ color: "var(--paper)" }}>{host}/yourname</span> anywhere you would put a DM button.</p>
            <div className="logos">
              <span>Celo</span><span>Self Agent ID</span><span>Altana</span><span>x402</span><span>ERC-8004</span><span>ERC-8021</span>
            </div>
          </div>
          <div className="reveal" style={{ ["--d" as string]: "120ms" }}>
            <CreateInbox />
          </div>
        </div>
      </section>

      <footer className="footer">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/logo-icon.png" alt="" />
        <div>HumanInbox · built on Celo for Agents Open for Business · <a href="/proof">Proof</a></div>
      </footer>
    </main>
  );
}
