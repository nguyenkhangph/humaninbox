/**
 * The HumanInbox agent, long-running. Every 20 s it pays out read messages and
 * refunds stale unread ones via Altana execute. It exits once its session is
 * revoked or expired.   npm run agent
 */
import "./_env";
import { agentTick } from "../src/lib/altana";

const EVERY_MS = Number(process.env.AGENT_INTERVAL_MS ?? 20_000);

async function main() {
  console.log(`HumanInbox agent started (every ${EVERY_MS / 1000}s)`);
  for (;;) {
    try {
      const r = await agentTick();
      for (const d of r.done) console.log(new Date().toISOString(), d.kind, d.messageId, d.tx ?? d.error);
      if (r.status === "stopped") {
        console.log(`Agent stopped: ${r.stoppedReason}`);
        return;
      }
    } catch (e) {
      console.error("tick failed:", (e as Error).message);
    }
    await new Promise((r) => setTimeout(r, EVERY_MS));
  }
}

void main();
