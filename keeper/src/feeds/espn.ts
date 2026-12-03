import { LEAGUES, isSoccer, soccerHalfLeft, spreadFromMoneyline, type Sport } from "@vantline/model";
import { FEED_TIMEOUT_MS, canonTeam, gameKey, type FeedGame, type GameStatus } from "./types";

export function espnUrl(sport: Sport, yyyymmdd?: string): string {
  const base = `https://site.api.espn.com/apis/site/v2/sports/${LEAGUES[sport].espn}/scoreboard`;
  return yyyymmdd ? `${base}?dates=${yyyymmdd}` : base;
}

function mapStatus(state: string, name: string): GameStatus {
  if (/POSTPONED|CANCELED|CANCELLED|SUSPENDED/.test(name)) return "cancelled";
  if (state === "post") return "final";
  if (state === "in") return "live";
  return "scheduled";
}

/** ESPN details look like "DEN -8.5" (favourite + line) or "EVEN". */
export function parseEspnSpread(details: string | undefined, home: string, away: string): number | undefined {
  if (!details) return undefined;
  if (/EVEN|PK/i.test(details)) return 0;
  const m = /^([A-Z]{2,4})\s+([-+]?\d+(?:\.\d+)?)$/.exec(details.trim());
  if (!m) return undefined;
  const fav = canonTeam(m[1]);
  const line = Number(m[2]); // negative for the favourite
  if (fav === canonTeam(home)) return line;
  if (fav === canonTeam(away)) return -line;
  return undefined;
}

/** Soccer odds are a three-way moneyline plus an over/under, turned into a goal line for the model. */
export function parseSoccerOdds(odds: any): { homeSpread?: number; total?: number } {
  if (!odds) return {};
  const total = Number(odds.overUnder) > 0 ? Number(odds.overUnder) : undefined;
  const price = (side: "home" | "away") => odds.moneyline?.[side]?.close?.odds ?? odds.moneyline?.[side]?.open?.odds ?? odds[`${side}TeamOdds`]?.moneyLine;
  return { total, homeSpread: spreadFromMoneyline({ home: price("home"), draw: odds.drawOdds?.moneyLine, away: price("away") }, total) };
}

export function parseEspn(sport: Sport, json: any, seenAt = Date.now()): FeedGame[] {
  const out: FeedGame[] = [];
  for (const e of json?.events ?? []) {
    const c = e.competitions?.[0];
    if (!c) continue;
    const home = c.competitors.find((t: any) => t.homeAway === "home");
    const away = c.competitors.find((t: any) => t.homeAway === "away");
    if (!home || !away) continue;
    const h = canonTeam(home.team.abbreviation, sport);
    const a = canonTeam(away.team.abbreviation, sport);
    const start = Date.parse(e.date);
    // Key on the US (ET) calendar date, matching CBS's NBA_YYYYMMDD_AWAY@HOME codes.
    const et = new Date(start - 5 * 3600_000);
    const ymd = `${et.getUTCFullYear()}${String(et.getUTCMonth() + 1).padStart(2, "0")}${String(et.getUTCDate()).padStart(2, "0")}`;
    const st = e.status ?? c.status;
    const period = Number(st.period ?? 0);
    const line = isSoccer(sport) ? parseSoccerOdds(c.odds?.[0]) : { homeSpread: parseEspnSpread(c.odds?.[0]?.details, h, a) };
    out.push({
      source: "espn",
      sport,
      key: gameKey(sport, ymd, a, h),
      home: h,
      away: a,
      homeScore: Number(home.score ?? 0),
      awayScore: Number(away.score ?? 0),
      status: mapStatus(st.type.state, st.type.name),
      period,
      clockSecs: isSoccer(sport) ? soccerHalfLeft(period, Number(st.clock ?? 0)) : Number(st.clock ?? 0),
      providerId: String(e.id),
      startTs: Math.floor(start / 1000),
      ...line,
      seenAt,
    });
  }
  return out;
}

export async function fetchEspn(sport: Sport, yyyymmdd?: string): Promise<FeedGame[]> {
  const r = await fetch(espnUrl(sport, yyyymmdd), {
    headers: { "cache-control": "no-cache" },
    signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
  });
  if (!r.ok) throw new Error(`espn ${r.status}`);
  return parseEspn(sport, await r.json());
}
