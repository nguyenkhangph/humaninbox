import CreateInbox from "@/components/CreateInbox";

export default function Home() {
  return (
    <main>
      <section className="hero">
        <h1>
          A DM link only <span className="hl">real people</span> can use.
        </h1>
        <p className="muted" style={{ fontSize: "1.08rem" }}>
          Put it in your bio. To message you, a stranger proves they are a unique human with Self, sends one message a day at most, and pays
          you a small fee from their own wallet. Bots and unverified AI agents are turned away before they can pay.
        </p>
      </section>
      <CreateInbox />
      <div className="card">
        <h2>How it works</h2>
        <ol className="steps">
          <li className="step done"><span className="num">1</span><div><h3>Self check first</h3><p className="small muted">Every request is signed by a Self Agent ID agent and checked on Celo before anything else runs. No proof, no service (401).</p></div></li>
          <li className="step done"><span className="num">2</span><div><h3>One message per human per day</h3><p className="small muted">Counted by the person, not the agent. A second agent of the same person is refused (429) and never charged.</p></div></li>
          <li className="step done"><span className="num">3</span><div><h3>The sender pays, over x402</h3><p className="small muted">USD₮ on Celo through Celo&apos;s x402 facilitator. Read it and the fee is yours; leave it unread and the agent refunds the sender.</p></div></li>
          <li className="step done"><span className="num">4</span><div><h3>An agent with a leash</h3><p className="small muted">Payouts and refunds are made by an Altana agent wallet under a session key: daily cap, USD₮-transfer-only allowlist, expiry, revocable in one transaction.</p></div></li>
        </ol>
      </div>
      <p className="foot">
        Built on Celo · Self Agent ID · Altana · x402 · <a href="/proof">Proof</a>
      </p>
    </main>
  );
}
