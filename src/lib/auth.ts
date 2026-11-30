import { getAddress, recoverMessageAddress, type Address, type Hex } from "viem";
import { publicClient } from "./altana";

/**
 * Creators sign a short plain-text message with their wallet. No passwords,
 * no sessions. Works with EOAs and smart wallets (viem's verifyMessage on a
 * public client handles ERC-1271 / ERC-6492).
 */
export { authMessage } from "./authMessage";

export type AuthHeader = { address: Address; message: string; signature: Hex };

export function encodeAuth(a: AuthHeader): string {
  return btoa(JSON.stringify(a));
}

const MAX_AGE_MS = 10 * 60 * 1000;

export async function checkAuth(req: Request, action: string, handle: string): Promise<Address | null> {
  const raw = req.headers.get("x-hi-auth");
  if (!raw) return null;
  let a: AuthHeader;
  try {
    a = JSON.parse(atob(raw));
  } catch {
    return null;
  }
  const lines = Object.fromEntries(
    a.message
      .split("\n")
      .slice(1)
      .map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]),
  );
  if (!a.message.startsWith("HumanInbox\n") || lines.action !== action || lines.handle !== handle) return null;
  const issued = Date.parse(lines.issued ?? "");
  if (!Number.isFinite(issued) || Math.abs(Date.now() - issued) > MAX_AGE_MS) return null;
  // EOAs (MiniPay, MetaMask): recover locally, no RPC.
  try {
    const rec = await recoverMessageAddress({ message: a.message, signature: a.signature });
    if (rec.toLowerCase() === a.address.toLowerCase()) return getAddress(a.address);
  } catch {
    /* not a plain ECDSA signature: fall through to ERC-1271 / ERC-6492 */
  }
  try {
    const ok = await publicClient().verifyMessage({ address: getAddress(a.address), message: a.message, signature: a.signature });
    return ok ? getAddress(a.address) : null;
  } catch {
    return null;
  }
}
