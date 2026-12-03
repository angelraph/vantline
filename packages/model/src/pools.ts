import { isSoccer, type Sport } from "./leagues";

/**
 * User-funded pools: anyone can open one for a game with their own wallet, using a pm-AMM bet
 * vault. Stakes close before kickoff, the winning side splits the pot, and a pool that never
 * launches pays every stake back. The site uses these rules to build a pool and the keeper uses
 * the same ones to decide which pools it will launch and settle.
 */
export const POOL = {
  /** Stakes close this long before the scheduled start. */
  closeBeforeStartSecs: 60,
  /** The program allows stakes for at most 7 days. */
  maxCommitSecs: 7 * 86_400,
  minCommitSecs: 120,
  /** If the keeper doesn't settle, anyone can call the pool off this long after its market ends. */
  voidGraceSecs: 86_400,
  /** Nothing goes into a tradable pool, so nobody can trade against the stakes during the game. */
  lpBps: 0,
  minTotalUsdc: 1,
  /** Smallest stake the program takes. */
  minStakeUsdc: 1,
  /** The program won't launch a pool with less than this share of the pot on either side. */
  minSideShare: 0.01,
  /** Kept from a returned launch deposit: the fee, and enough for the keeper's account to stay open. */
  depositKeptLamports: 1_000_000,
  /** A pool still unlaunched this long after the start is left alone, which refunds it. */
  launchUntilAfterStartSecs: 300,
} as const;

/** How long the pool's market runs after stakes close. It can only settle after that. */
export function poolMarketSecs(sport: Sport): number {
  return Math.round((isSoccer(sport) ? 2.5 : sport === "nfl" ? 4 : 3.25) * 3600);
}

/** "TOT beats FUL? EPL 12/03 #401878749": the number is how the keeper knows which game it is. */
export function poolName(g: { home: string; away: string; sport: Sport; gameId: string }): string {
  return `${g.home} beats ${g.away}? ${g.sport.toUpperCase()} #${g.gameId}`.slice(0, 64);
}

export function poolGameId(name: string): string | null {
  return /#(\d{1,18})$/.exec(name)?.[1] ?? null;
}

export interface PoolTerms {
  resolver: string;
  collateralMint: string;
  commitEndTs: number;
  marketEndTs: number;
  lpBps: number;
  allowlistLen: number;
  voidGraceSecs: number;
}

/** Why a vault isn't a fair pool for this game, or null when it is. */
export function poolProblem(v: PoolTerms, want: { keeper: string; usdcMint: string; startTs: number; sport: Sport }): string | null {
  if (v.resolver !== want.keeper) return "settled by someone else";
  if (v.collateralMint !== want.usdcMint) return "not in USDC";
  if (v.allowlistLen !== 0) return "not open to everyone";
  if (v.lpBps !== POOL.lpBps) return "puts stakes into a tradable pool";
  if (v.commitEndTs > want.startTs) return "takes stakes after the start";
  const secs = v.marketEndTs - v.commitEndTs;
  if (secs < poolMarketSecs(want.sport) - 600 || secs > 24 * 3600) return "ends at the wrong time";
  if (v.voidGraceSecs < 3600 || v.voidGraceSecs > 7 * 86_400) return "refund delay out of range";
  return null;
}

/** What `stake` on one side pays if that side wins, with the stakes as they are now. */
export function poolPayout(stake: number, sideTotal: number, otherTotal: number, alreadyIn = false): number {
  const side = alreadyIn ? sideTotal : sideTotal + stake;
  return side <= 0 ? 0 : (stake / side) * (side + otherTotal);
}
