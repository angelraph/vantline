/**
 * Collects close NBA finishes for Rewind from ESPN's play-by-play.
 *
 *   npx tsx src/rewind-library.ts [--from 20261021] [--to 20261202] [--max 60]
 *
 * The result goes to data/, which git ignores: publishing it would give away the answers.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseClock, rewindScript, type RewindScript } from "@vantline/model";

const args = process.argv.slice(2);
const opt = (k: string, d: string) => (args.includes(`--${k}`) ? args[args.indexOf(`--${k}`) + 1] : d);
const API = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba";
const get = async (u: string) => {
  const r = await fetch(u, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`${r.status} ${u}`);
  return (await r.json()) as any;
};
const day = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));

async function main() {
  const max = Number(opt("max", "60"));
  const out: RewindScript[] = [];
  let looked = 0;
  for (let t = day(opt("to", "20261202")); t >= day(opt("from", "20261021")) && out.length < max; t -= 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10).replace(/-/g, "");
    const board = await get(`${API}/scoreboard?dates=${date}`).catch((e) => (console.log(String(e)), null));
    for (const e of board?.events ?? []) {
      const c = e.competitions[0];
      const side = (w: string) => c.competitors.find((x: any) => x.homeAway === w);
      const [h, a] = [side("home"), side("away")];
      if (!e.status.type.completed || e.status.period !== 4 || Math.abs(h.score - a.score) > 9) continue;
      looked++;
      try {
        const s = await get(`${API}/summary?event=${e.id}`);
        const plays = (s.plays ?? []).map((p: any) => ({ period: p.period.number, clockSecs: parseClock(p.clock.displayValue), home: p.homeScore, away: p.awayScore }));
        const script = rewindScript({ gameId: String(e.id), date, home: h.team.abbreviation, away: a.team.abbreviation, homeSpread: Number(s.pickcenter?.[0]?.spread ?? 0) }, plays);
        const f = script?.events.at(-1);
        if (script && f && f.h === Number(h.score) && f.a === Number(a.score)) out.push(script);
      } catch (err: any) {
        console.log(`skip ${e.id}: ${err.message}`);
      }
      await new Promise((ok) => setTimeout(ok, 250));
    }
  }
  const dir = join(__dirname, "..", "..", "data");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "rewind-library.json"), JSON.stringify(out));
  const homeWins = out.filter((s) => s.events.at(-1)!.h > s.events.at(-1)!.a).length;
  console.log(`${out.length} finishes kept from ${looked} close games, home won ${homeWins}`);
}
main().catch((e) => (console.error(e), process.exit(1)));
