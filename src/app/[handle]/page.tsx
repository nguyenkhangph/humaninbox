import { notFound } from "next/navigation";
import SendFlow from "@/components/SendFlow";
import { creators, HANDLE_RE } from "@/lib/store/repo";
import { chain, settings } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  return { title: `Message @${handle} · HumanInbox` };
}

export default async function HandlePage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  if (!HANDLE_RE.test(handle)) notFound();
  const c = await creators.get(handle);
  if (!c) notFound();
  const profile = {
    handle: c.handle,
    displayName: c.displayName,
    bio: c.bio,
    priceUnits: c.priceUnits,
    refundAfterHours: settings.refundAfterMs() / 3_600_000,
    asset: chain().usdt,
  };
  return (
    <main>
      <section className="card profile">
        <div className="avatar">{c.displayName.slice(0, 1).toUpperCase()}</div>
        <h1>{c.displayName}</h1>
        <p className="muted">@{c.handle}</p>
        {c.bio && <p>{c.bio}</p>}
        <div className="rules">
          <span className="chip ok">Verified humans only</span>
          <span className="chip">1 message per person per day</span>
          <span className="chip">Sender pays</span>
        </div>
      </section>
      <SendFlow profile={profile} />
      <p className="foot">
        Bots and unverified AI agents are refused before they can pay. <a href="/proof">See the on-chain proof</a>.
      </p>
    </main>
  );
}
