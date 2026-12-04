import { NextResponse } from "next/server";
import { networkStats } from "@/lib/server/data";
import type { Cluster } from "@vantline/config";

export const dynamic = "force-dynamic";
// The first read after a cold start fetches the older history in full.
export const maxDuration = 60;

export async function GET(req: Request) {
  const cluster = (new URL(req.url).searchParams.get("cluster") === "mainnet" ? "mainnet" : "devnet") as Cluster;
  try {
    return NextResponse.json(await networkStats(cluster), { headers: { "cache-control": "public, s-maxage=15, stale-while-revalidate=60" } });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? String(e) }, { status: 500 });
  }
}
