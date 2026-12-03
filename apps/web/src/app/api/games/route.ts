import { NextResponse } from "next/server";
import { listGames, listRecentGames } from "@/lib/server/data";
import type { Cluster } from "@vantline/config";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const cluster = (q.get("cluster") === "mainnet" ? "mainnet" : "devnet") as Cluster;
  try {
    const games = q.get("recent") ? await listRecentGames(cluster) : await listGames(cluster);
    return NextResponse.json({ cluster, games, ts: Date.now() }, { headers: { "cache-control": "public, s-maxage=3, stale-while-revalidate=10" } });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? String(e) }, { status: 500 });
  }
}
