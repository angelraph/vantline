/**
 * Replays every recorded game from the keeper's event log with the score shield on and off,
 * and writes the comparison for the stats page.
 *
 *   npx tsx src/replay.ts [--cluster devnet] [--out ../apps/web/src/data/replay.json]
 *
 * Inputs are the verified score updates the keeper actually posted (fair price after each one).
 * Each replay starts with the pool at the first update's fair price, so only in-game moves count.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { replayGame, secondsRemaining, type Sport } from "@vantline/model";

const args = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const cluster = opt("cluster", "devnet");
const ROOT = join(__dirname, "..", "..");
const src = join(ROOT, "data", `events-${cluster}.jsonl`);
const out = opt("out", join(ROOT, "apps", "web", "src", "data", "replay.json"));

type Ev = Record<string, any> & { type: string; ts: number; key: string };
const events: Ev[] = readFileSync(src, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));

const PERIOD = (p: number) => (p > 4 ? `OT${p - 4 > 1 ? p - 4 : ""}` : `Q${p}`);
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// More than this much game clock between two recorded updates means the feed had a hole.
const HOLE_SECS = 180;
const gameSecs = (sport: Sport, s: Ev) => secondsRemaining(sport, s.period, s.clock);

const games = new Map<string, { open?: Ev; scores: Ev[]; final?: Ev }>();
for (const e of events) {
  const g = games.get(e.key) ?? { scores: [] };
  games.set(e.key, g);
  if (e.type === "market_opened" && !g.open) g.open = e;
  if (e.type === "score") g.scores.push(e);
  if (e.type === "final") g.final = e;
}

const rows: Array<Record<string, any> & { lostToSnipers: number; recaptured: number; depositUsdc: number; updates: number; sniperFees: number; holes: number }> = [];
for (const [key, g] of games) {
  if (!g.open || g.scores.length < 5) continue;
  const scores = [...g.scores].sort((a, b) => a.seq - b.seq);
  const [, , matchup] = key.split(":");
  const [away, home] = matchup.split("@");
  const sport = key.split(":")[0] as Sport;
  const r = replayGame({
    depositUsdc: g.open.liquidityUsdc ?? 100,
    openTs: g.open.ts,
    endTs: g.open.endTs,
    startPrice: scores[0].fairBps / 1e4,
    updates: scores.slice(1).map((s, i) => ({ ts: s.ts, fair: s.fairBps / 1e4, reset: gameSecs(sport, scores[i]) - gameSecs(sport, s) > HOLE_SECS, label: `${PERIOD(s.period)} ${clock(s.clock)} · ${away} ${s.away}-${s.home} ${home}` })),
  });
  const top = [...r.steps].sort((a, b) => b.sniperProfit - a.sniperProfit).slice(0, 3);
  rows.push({
    key,
    gameId: g.open.gameId,
    away,
    home,
    final: g.final ? { away: g.final.away, home: g.final.home } : null,
    depositUsdc: r.depositUsdc,
    updates: r.updates,
    jumps: r.jumps,
    holes: r.holes,
    lostToSnipers: +r.lostToSnipers.toFixed(4),
    recaptured: +r.recaptured.toFixed(4),
    sniperFees: +r.sniperFees.toFixed(4),
    avgStaleGapOff: +r.avgStaleGapOff.toFixed(4),
    avgStaleGapOn: +r.avgStaleGapOn.toFixed(4),
    biggest: top.map((s) => ({ label: s.label, from: +s.offBefore.toFixed(4), to: +s.fair.toFixed(4), sniperProfit: +s.sniperProfit.toFixed(4) })),
    series: r.steps.map((s) => [s.ts, +s.fair.toFixed(4), +s.offBefore.toFixed(4)]),
  });
}
rows.sort((a, b) => b.lostToSnipers - a.lostToSnipers);

const sum = (k: "lostToSnipers" | "recaptured" | "depositUsdc" | "updates" | "sniperFees" | "holes") => rows.reduce((s, r) => s + r[k], 0);
const result = {
  cluster,
  generatedAt: Math.floor(Date.now() / 1000),
  method:
    "Each game's verified score updates are replayed through the pm-AMM curve twice. Shield off: the pool keeps the old price after a score and a sniper makes the most profitable USDC trade against it, paying the 2% fee. Shield on: the score transaction moves the pool to fair value with a fee-free YES/NO swap. Liquidity decays with the square root of time left, as in the dynamic pm-AMM. Gaps of more than three minutes of game clock between recorded updates are skipped, not counted.",
  totals: {
    games: rows.length,
    updates: sum("updates"),
    holes: sum("holes"),
    depositUsdc: sum("depositUsdc"),
    lostToSnipers: +sum("lostToSnipers").toFixed(4),
    recaptured: +sum("recaptured").toFixed(4),
    sniperFees: +sum("sniperFees").toFixed(4),
    // What the live shield actually captured on-chain (limited by keeper inventory).
    liveRecaptured: +events.filter((e) => e.type === "score" && e.shield).reduce((s, e) => s + e.shield.captured / 1e6, 0).toFixed(4),
    liveShieldUpdates: events.filter((e) => e.type === "score" && e.shield).length,
  },
  games: rows,
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(result, null, 1));
const t = result.totals;
console.log(`${t.games} games, ${t.updates} updates (${t.holes} skipped as feed gaps),$${t.depositUsdc} deposited`);
console.log(`shield off: snipers take $${t.lostToSnipers.toFixed(2)} (${((t.lostToSnipers / t.depositUsdc) * 100).toFixed(1)}% of deposits), paying $${t.sniperFees.toFixed(2)} in fees`);
console.log(`shield on:  $${t.recaptured.toFixed(2)} recaptured for LPs`);
for (const r of rows) console.log(`  ${r.key.padEnd(24)} off -$${r.lostToSnipers.toFixed(2).padStart(6)}  on +$${r.recaptured.toFixed(2).padStart(6)}  gap ${(r.avgStaleGapOff * 100).toFixed(1)}% -> ${(r.avgStaleGapOn * 100).toFixed(1)}%`);
