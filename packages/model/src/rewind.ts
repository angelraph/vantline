import { homeWinProb } from "./index";

/**
 * Rewind: the last minutes of a finished NBA game, replayed as a real devnet market.
 * Teams and date stay hidden until the end. Before trading opens the keeper publishes a hash of the
 * whole script, and afterwards the script itself, so anyone can check nothing was changed on the way.
 */
export const REWIND = {
  /** Game time replayed. */
  gameSecs: 480,
  /** Pause between the market opening and the clock starting, for players to join. */
  lobbySecs: 25,
  /** How long those minutes take to play. */
  playSecs: 265,
  /** The last update lands this long before the market closes, so its price move still counts. */
  tailSecs: 12,
  /** Refresh the price at least this often, because the clock moves it even without a basket. */
  driftSecs: 12,
  /** Paid to the Rewind wallet by a start request, which is how the keeper finds the request. */
  requestLamports: 20_000,
  requestMemo: "vantline-rewind:start",
  /** Test USDC in each round's pool. */
  liquidityUsdc: 100,
} as const;

export const REWIND_MARKET_SECS = REWIND.lobbySecs + REWIND.playSecs + REWIND.tailSecs;

export interface RewindEvent {
  /** Seconds left in the game. */
  c: number;
  h: number;
  a: number;
}

export interface RewindScript {
  /** ESPN event id. */
  gameId: string;
  date: string;
  home: string;
  away: string;
  homeSpread: number;
  /** First entry is the score when the replay starts; the last one is the final score. */
  events: RewindEvent[];
}

const line = (e: RewindEvent) => `${e.c},${e.h},${e.a}`;
export const packEvents = (ev: RewindEvent[]) => ev.map(line).join(";");
export const unpackEvents = (s: string): RewindEvent[] => s.split(";").map((x) => {
  const [c, h, a] = x.split(",").map(Number);
  return { c, h, a };
});

/** The exact text whose SHA-256 is published before trading opens. */
export function rewindCommitText(s: { gameId: string; date: string; home: string; away: string; events: string; salt: string }): string {
  return ["vantline-rewind", s.gameId, s.date, s.away, s.home, s.events, s.salt].join("|");
}

/** Wall-clock time (unix seconds) at which the game clock shows `c` seconds left. */
export const rewindTimeOf = (c: number, playStart: number): number => playStart + ((REWIND.gameSecs - c) / REWIND.gameSecs) * REWIND.playSecs;

/** Seconds left on the game clock at `now`. */
export const rewindClock = (now: number, playStart: number): number =>
  Math.min(REWIND.gameSecs, Math.max(0, REWIND.gameSecs - ((now - playStart) / REWIND.playSecs) * REWIND.gameSecs));

/** The score showing when the clock reads `c`. */
export function rewindScoreAt(events: RewindEvent[], c: number): RewindEvent {
  let cur = events[0];
  for (const e of events) if (e.c >= c) cur = e;
  return cur;
}

export const rewindFair = (e: { h: number; a: number }, c: number, homeSpread: number): number =>
  homeWinProb({ sport: "nba", homeScore: e.h, awayScore: e.a, secsLeft: c, homeSpread });

/** Turn ESPN's play-by-play into a script, or null if the finish wasn't close enough to be worth playing. */
export function rewindScript(
  meta: Omit<RewindScript, "events">,
  plays: { period: number; clockSecs: number; home: number; away: number }[],
): RewindScript | null {
  if (plays.some((p) => p.period > 4)) return null;
  const before = plays.filter((p) => p.period < 4 || p.clockSecs > REWIND.gameSecs).at(-1);
  const last = plays.at(-1);
  if (!before || !last || last.home === last.away) return null;
  const events: RewindEvent[] = [{ c: REWIND.gameSecs, h: before.home, a: before.away }];
  for (const p of plays) {
    if (p.period !== 4 || p.clockSecs > REWIND.gameSecs) continue;
    const prev = events.at(-1)!;
    if (p.home === prev.h && p.away === prev.a) continue;
    // A score that goes down is a stat correction; the feed's order can't be trusted around it.
    if (p.home < prev.h || p.away < prev.a || Math.floor(p.clockSecs) > prev.c) return null;
    const c = Math.floor(p.clockSecs);
    if (c === prev.c && events.length > 1) Object.assign(prev, { h: p.home, a: p.away });
    else events.push({ c, h: p.home, a: p.away });
  }
  if (events.length < 12 || events.length > 60) return null;
  if (Math.abs(events[0].h - events[0].a) > 8) return null;
  const late = rewindScoreAt(events, 90);
  if (Math.abs(late.h - late.a) > 5) return null;
  const leads = events.map((e) => Math.sign(e.h - e.a)).filter(Boolean);
  if (leads.filter((x, i) => i && x !== leads[i - 1]).length < 1) return null;
  return { ...meta, events };
}

export interface RewindTrade {
  wallet: string;
  /** Changes over one transaction, in raw 6-decimal units. */
  usdc: number;
  yes: number;
  no: number;
}

/** Profit per wallet: USDC out minus USDC in, plus $1 for every winning share still held. */
export function rewindResults(trades: RewindTrade[], homeWon: boolean): { wallet: string; pnl: number }[] {
  const by = new Map<string, number>();
  for (const t of trades) by.set(t.wallet, (by.get(t.wallet) ?? 0) + t.usdc + (homeWon ? t.yes : t.no));
  return [...by].map(([wallet, pnl]) => ({ wallet, pnl })).sort((a, b) => b.pnl - a.pnl);
}
