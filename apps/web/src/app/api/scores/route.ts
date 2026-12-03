import { NextResponse } from "next/server";
import { listGames } from "@/lib/server/data";
import type { Cluster } from "@vantline/config";
import { ALL_SPORTS, SOCCER_SPORTS, isSport } from "@vantline/model";

export const dynamic = "force-dynamic";

/** Scoreboard for a date (YYYYMMDD, ET) across leagues, merged with on-chain records. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const cluster = (q.get("cluster") === "mainnet" ? "mainnet" : "devnet") as Cluster;
  const date = /^\d{8}$/.test(q.get("date") ?? "") ? q.get("date")! : undefined;
  const sports = (q.get("sports") ?? ALL_SPORTS.join(",")).split(",").flatMap((s) => (s === "soccer" ? SOCCER_SPORTS : [s])).filter(isSport);
  try {
    const games = await listGames(cluster, sports, date);
    return NextResponse.json({ cluster, date: date ?? null, games, ts: Date.now() }, { headers: { "cache-control": "public, s-maxage=4, stale-while-revalidate=20" } });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? String(e) }, { status: 500 });
  }
}
