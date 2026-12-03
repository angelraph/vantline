import type { Sport } from "@vantline/model";

export type GameStatus = "scheduled" | "live" | "final" | "cancelled";

/** One provider's view of one game, normalized. */
export interface FeedGame {
  source: SourceId;
  sport: Sport;
  /** Canonical key shared across providers: `${sport}:${yyyymmdd}:${AWAY}@${HOME}` (UTC date of tip-off per ESPN). */
  key: string;
  home: string;
  away: string;
  homeScore: number;
  awayScore: number;
  status: GameStatus;
  /** 1-based period; 0 before tip-off; >4 = overtime. */
  period: number;
  /** Seconds left in the current period. */
  clockSecs: number;
  /** Provider event id (ESPN id is used as the on-chain game_id). */
  providerId?: string;
  startTs?: number;
  /** Pregame home line (sportsbook convention, -3.5 = home favoured). */
  homeSpread?: number;
  /** Local receive time (ms). */
  seenAt: number;
}

/** A feed that never answers must not hold up the loop. */
export const FEED_TIMEOUT_MS = 8000;

export type SourceId = "espn" | "cbs";

/** Bit per source in the on-chain `sources` bitmap. */
export const SOURCE_BIT: Record<SourceId, number> = { espn: 1, cbs: 2 };

/**
 * Providers disagree on a few abbreviations; normalize to one canonical set.
 */
const ALIASES: Record<string, string> = {
  NYK: "NY", GSW: "GS", SAS: "SA", NOP: "NO", NOR: "NO", UTA: "UTAH", UTH: "UTAH",
  WAS: "WSH", PHO: "PHX", BRK: "BKN", BKN: "BKN", CHO: "CHA", CHH: "CHA", LA: "LAC",
  JAC: "JAX", // CBS writes JAC for Jacksonville, ESPN writes JAX
};

export function canonTeam(abbr: string): string {
  const a = abbr.trim().toUpperCase();
  return ALIASES[a] ?? a;
}

export function gameKey(sport: Sport, yyyymmdd: string, away: string, home: string): string {
  return `${sport}:${yyyymmdd}:${canonTeam(away)}@${canonTeam(home)}`;
}
