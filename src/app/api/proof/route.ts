import { NextResponse } from "next/server";
import { buildProof } from "@/lib/proof";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await buildProof());
}
