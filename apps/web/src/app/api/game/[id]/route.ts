import { NextResponse } from "next/server";
import { gameHistory, listGames } from "@/lib/server/data";
import type { Cluster } from "@vantline/config";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cluster = (new URL(req.url).searchParams.get("cluster") === "mainnet" ? "mainnet" : "devnet") as Cluster;
  try {
    const games = await listGames(cluster, ["nba", "nfl"]);
    const game = games.find((g) => g.gameId === id);
    if (!game) return NextResponse.json({ error: "game not found" }, { status: 404 });
    const history = game.gamePda ? await gameHistory(cluster, game.gamePda).catch((e) => (console.error("history failed:", e?.message ?? e), [])) : [];
    return NextResponse.json({ cluster, game, history, ts: Date.now() });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message ?? String(e) }, { status: 500 });
  }
}
