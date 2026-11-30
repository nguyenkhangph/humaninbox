import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkAuth } from "@/lib/auth";
import { settings, usdtToUnits } from "@/lib/config";
import { creators, HANDLE_RE, RESERVED_HANDLES } from "@/lib/store/repo";
import { durableStorageError } from "@/lib/store/kv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  handle: z.string().regex(HANDLE_RE, "3–24 chars: a-z, 0-9, _"),
  displayName: z.string().trim().min(1).max(60),
  bio: z.string().trim().max(200).default(""),
  priceUsdt: z.string().regex(/^\d+(\.\d{1,6})?$/, "Price like 0.10"),
});

/** Create or update an inbox. Signed by the creator's wallet. */
export async function POST(req: NextRequest) {
  const storageErr = durableStorageError();
  if (storageErr) return NextResponse.json({ error: storageErr }, { status: 503 });
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch (e) {
    return NextResponse.json({ error: e instanceof z.ZodError ? e.issues[0]?.message : "Bad JSON" }, { status: 400 });
  }
  if (RESERVED_HANDLES.has(body.handle)) return NextResponse.json({ error: "That handle is reserved" }, { status: 400 });
  const wallet = await checkAuth(req, "save-inbox", body.handle);
  if (!wallet) return NextResponse.json({ error: "Wallet signature missing or invalid" }, { status: 401 });

  const priceUnits = usdtToUnits(body.priceUsdt);
  if (priceUnits < settings.minPriceUnits || priceUnits > settings.maxPriceUnits) {
    return NextResponse.json({ error: "Price must be between 0.01 and 5 USDT" }, { status: 400 });
  }
  const ok = await creators.upsert({
    handle: body.handle,
    displayName: body.displayName,
    bio: body.bio,
    wallet,
    priceUnits: priceUnits.toString(),
    createdAt: Date.now(),
  });
  if (!ok) return NextResponse.json({ error: "That handle belongs to another wallet" }, { status: 409 });
  return NextResponse.json({ ok: true, handle: body.handle });
}

/** Look up the inbox that belongs to a wallet. */
export async function GET(req: NextRequest) {
  const wallet = req.nextUrl.searchParams.get("wallet");
  if (!wallet) return NextResponse.json({ error: "wallet required" }, { status: 400 });
  const c = await creators.byWallet(wallet);
  return NextResponse.json({ creator: c ?? null });
}
