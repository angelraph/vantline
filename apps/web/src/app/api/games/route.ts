import { NextResponse } from "next/server";
import { listGames } from "@/lib/server/data";
import type { Cluster } from "@vantline/config";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const cluster = (new URL(req.url).searchParams.get("cluster") === "mainnet" ? "mainnet" : "devnet") as Cluster;
  try {
    const games = await listGames(cluster, ["nba", "nfl"]);
    return NextResponse.json({ cluster, games, ts: Date.now() }, { headers: { "cache-control": "public, s-maxage=3, stale-while-revalidate=10" } });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? String(e) }, { status: 500 });
  }
}
