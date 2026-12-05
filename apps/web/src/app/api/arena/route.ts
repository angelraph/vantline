import { NextResponse } from "next/server";
import { arenaTotals } from "@/lib/server/rewind";

export const dynamic = "force-dynamic";

/** Shield Arena totals: what the house sniper took from open pools and from shielded ones, read from chain. */
export async function GET() {
  try {
    return NextResponse.json(await arenaTotals(), { headers: { "cache-control": "public, max-age=15" } });
  } catch (e: any) {
    console.error("arena:", String(e?.message ?? e).split("\n")[0]);
    return NextResponse.json({ error: "Arena totals are not available right now" }, { status: 502 });
  }
}
