import { LEAGUES, isSoccer, parseClock, type Sport } from "@vantline/model";
import { FEED_TIMEOUT_MS, gameKey, type FeedGame, type GameStatus } from "./types";

/**
 * CBS Sports scoreboard (HTML). Independent second source.
 * Each game is a `div.single-score-card` carrying `data-abbrev="NBA_YYYYMMDD_AWAY@HOME"`
 * and a table whose rows are [away, home] with a `td.total` score.
 * The NFL page is built differently (see parseCbsCards).
 */

// CBS often refuses requests that claim to be a browser; a plain client name is accepted.
const UA = "scoreboard-client/1.0";

/** The NFL page always shows the whole current week; the others take a date. */
export function cbsUrl(sport: Sport, yyyymmdd?: string): string {
  return `https://www.cbssports.com/${LEAGUES[sport].cbs}/scoreboard/${yyyymmdd && sport !== "nfl" ? `${yyyymmdd}/` : ""}`;
}

const ORDINAL: Record<string, number> = { "1st": 1, "2nd": 2, "3rd": 3, "4th": 4 };

/** "1st 11:29", "End 2nd", "Halftime", "OT 2:01", "2OT 0:44.2", "Final", "Final/OT". */
export function parseCbsStatus(text: string, cardClass: string): { status: GameStatus; period: number; clockSecs: number } {
  const t = text.replace(/\s+/g, " ").trim();
  if (/postp|cancel|suspend/i.test(t)) return { status: "cancelled", period: 0, clockSecs: 0 };
  // A delay is a pause, not a cancellation.
  if (/delay/i.test(t)) return { status: /pregame/.test(cardClass) ? "scheduled" : "live", period: 0, clockSecs: 0 };
  if (/^final/i.test(t) || /\bpostgame\b/.test(cardClass)) return { status: "final", period: 0, clockSecs: 0 };
  if (/pregame/.test(cardClass) || t === "") return { status: "scheduled", period: 0, clockSecs: 0 };
  if (/^half/i.test(t)) return { status: "live", period: 2, clockSecs: 0 };
  let m = /^End (?:of )?(1st|2nd|3rd|4th)/i.exec(t);
  if (m) return { status: "live", period: ORDINAL[m[1].toLowerCase()], clockSecs: 0 };
  m = /^(1st|2nd|3rd|4th)\s+([\d:.]+)/i.exec(t);
  if (m) return { status: "live", period: ORDINAL[m[1].toLowerCase()], clockSecs: parseClock(m[2]) };
  m = /^(\d*)OT\s*([\d:.]*)/i.exec(t);
  if (m) return { status: "live", period: 4 + (m[1] ? Number(m[1]) : 1), clockSecs: parseClock(m[2] || "0") };
  return { status: "live", period: 0, clockSecs: 0 };
}

/**
 * Soccer cards only confirm scores and the final whistle. Their running clock is never used for
 * pricing (period 0), so a goal that VAR takes back can't linger because this slower page shows it.
 */
export function parseCbsSoccerStatus(text: string, cardClass: string): GameStatus {
  const t = text.replace(/\s+/g, " ").trim();
  if (/postp|cancel|suspend|aband/i.test(t)) return "cancelled";
  if (/^(ft|full|final)\b/i.test(t)) return "final";
  // "AET" and shoot-out results include goals after the 90 minutes these markets settle on.
  if (/\b(aet|pens?)\b/i.test(t)) return "live";
  if (/\bpostgame\b/.test(cardClass)) return "final";
  return /pregame/.test(cardClass) ? "scheduled" : "live";
}

/**
 * NFL layout: `<article data-component="MiniGameCard" data-phase data-game-abbrev="NFL_...">` with
 * a MiniStatus and two MiniTeamRow blocks, away first, each holding the score in a MetricCell.
 */
function parseCbsCards(sport: Sport, html: string, seenAt: number): FeedGame[] {
  const out: FeedGame[] = [];
  for (const [card] of html.matchAll(/<article[^>]*data-component="MiniGameCard"[\s\S]*?<\/article>/g)) {
    const id = /data-game-abbrev="[A-Z]+_(\d{8})_([A-Z]+)@([A-Z]+)"/.exec(card);
    if (!id) continue;
    const phase = /data-phase="([^"]*)"/.exec(card)?.[1] ?? "";
    const rawStatus = /data-component="MiniStatus"[^>]*>([\s\S]*?)<\/span>/.exec(card)?.[1] ?? "";
    const st = parseCbsStatus(rawStatus.replace(/<[^>]*>/g, " "), phase);
    const scores = card
      .split('data-component="MiniTeamRow"')
      .slice(1)
      .map((row) => /data-component="MetricCell"[^>]*>(?:\s*<[^>]*>)*\s*(\d+)/.exec(row)?.[1]);
    // Without two readable scores the card proves nothing about a started game.
    const complete = scores.length === 2 && scores.every((x) => x !== undefined);
    if (!complete && (st.status === "live" || st.status === "final")) continue;
    const key = gameKey(sport, id[1], id[2], id[3]);
    const [away, home] = key.split(":")[2].split("@");
    out.push({
      source: "cbs", sport, key, home, away,
      awayScore: Number(scores[0] ?? 0), homeScore: Number(scores[1] ?? 0),
      status: st.status, period: st.period, clockSecs: st.clockSecs, seenAt,
    });
  }
  return out;
}

export function parseCbs(sport: Sport, html: string, seenAt = Date.now()): FeedGame[] {
  if (html.includes('data-component="MiniGameCard"')) return parseCbsCards(sport, html, seenAt);
  const out: FeedGame[] = [];
  const soccer = isSoccer(sport);
  const cardRe = /data-abbrev="([A-Z0-9]+)_(\d{8})_([A-Z0-9]+)@([A-Z0-9]+)"\s+class="single-score-card ([^"]*)"/g;
  const starts: { idx: number; ymd: string; away: string; home: string; cls: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = cardRe.exec(html))) starts.push({ idx: m.index, ymd: m[2], away: m[3], home: m[4], cls: m[5] });
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    const chunk = html.slice(s.idx, starts[i + 1]?.idx ?? s.idx + 20000);
    const statusText = soccer ? (/class="game-status[^"]*">(?:\s*<[^>]*>)*([^<]*)</.exec(chunk)?.[1] ?? "") : /class="game-status emphasis">([^<]*)</.exec(chunk)?.[1] ?? /class="game-status (?:final|postgame)[^"]*">([^<]*)</.exec(chunk)?.[1] ?? "";
    const st = soccer ? { status: parseCbsSoccerStatus(statusText, s.cls), period: 0, clockSecs: 0 } : parseCbsStatus(statusText, s.cls);
    const totals = [...chunk.matchAll(/<td class="total">\s*(\d+)\s*<\/td>/g)].map((x) => Number(x[1]));
    if (soccer && totals.length < 2 && (st.status === "live" || st.status === "final")) continue;
    // US sports list the away team first; soccer lists the home team first.
    const [first, second] = totals.length >= 2 ? totals : [0, 0];
    const [awayScore, homeScore] = soccer ? [second, first] : [first, second];
    const key = gameKey(sport, s.ymd, s.away, s.home, "cbs");
    const [away, home] = key.split(":")[2].split("@");
    out.push({
      source: "cbs",
      sport,
      key,
      home,
      away,
      homeScore,
      awayScore,
      status: st.status,
      period: st.period,
      clockSecs: st.clockSecs,
      seenAt,
    });
  }
  return out;
}

export async function fetchCbs(sport: Sport, yyyymmdd?: string): Promise<FeedGame[]> {
  const get = () =>
    fetch(cbsUrl(sport, yyyymmdd), {
      headers: { "user-agent": UA, accept: "text/html" },
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    });
  let r = await get();
  // CBS answers 406 now and then; the next request usually succeeds.
  for (let i = 0; r.status === 406 && i < 2; i++) {
    await r.body?.cancel();
    await new Promise((ok) => setTimeout(ok, 700));
    r = await get();
  }
  if (!r.ok) throw new Error(`cbs ${r.status}`);
  return parseCbs(sport, await r.text());
}
