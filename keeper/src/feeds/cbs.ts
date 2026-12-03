import type { Sport } from "@vantline/model";
import { parseClock } from "@vantline/model";
import { gameKey, type FeedGame, type GameStatus } from "./types";

/**
 * CBS Sports scoreboard (HTML). Independent second source.
 * Each game is a `div.single-score-card` carrying `data-abbrev="NBA_YYYYMMDD_AWAY@HOME"`
 * and a table whose rows are [away, home] with a `td.total` score.
 */

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export function cbsUrl(sport: Sport): string {
  return `https://www.cbssports.com/${sport}/scoreboard/`;
}

const ORDINAL: Record<string, number> = { "1st": 1, "2nd": 2, "3rd": 3, "4th": 4 };

/** "1st 11:29", "End 2nd", "Halftime", "OT 2:01", "2OT 0:44.2", "Final", "Final/OT". */
export function parseCbsStatus(text: string, cardClass: string): { status: GameStatus; period: number; clockSecs: number } {
  const t = text.replace(/\s+/g, " ").trim();
  if (/postp|cancel|suspend|delay/i.test(t)) return { status: "cancelled", period: 0, clockSecs: 0 };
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

export function parseCbs(sport: Sport, html: string, seenAt = Date.now()): FeedGame[] {
  const out: FeedGame[] = [];
  const cardRe = /data-abbrev="([A-Z]+)_(\d{8})_([A-Z]+)@([A-Z]+)"\s+class="single-score-card ([^"]*)"/g;
  const starts: { idx: number; ymd: string; away: string; home: string; cls: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = cardRe.exec(html))) starts.push({ idx: m.index, ymd: m[2], away: m[3], home: m[4], cls: m[5] });
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    const chunk = html.slice(s.idx, starts[i + 1]?.idx ?? s.idx + 20000);
    const statusText = /class="game-status emphasis">([^<]*)</.exec(chunk)?.[1] ?? /class="game-status (?:final|postgame)[^"]*">([^<]*)</.exec(chunk)?.[1] ?? "";
    const st = parseCbsStatus(statusText, s.cls);
    const totals = [...chunk.matchAll(/<td class="total">\s*(\d+)\s*<\/td>/g)].map((x) => Number(x[1]));
    const [awayScore, homeScore] = totals.length >= 2 ? totals : [0, 0];
    out.push({
      source: "cbs",
      sport,
      key: gameKey(sport, s.ymd, s.away, s.home),
      home: gameKey(sport, s.ymd, s.away, s.home).split("@")[1],
      away: gameKey(sport, s.ymd, s.away, s.home).split(":")[2].split("@")[0],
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

export async function fetchCbs(sport: Sport): Promise<FeedGame[]> {
  const r = await fetch(cbsUrl(sport), {
    headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml", "accept-language": "en-US,en;q=0.9" },
  });
  if (!r.ok) throw new Error(`cbs ${r.status}`);
  return parseCbs(sport, await r.text());
}
