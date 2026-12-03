/**
 * Vantline pricing model.
 *
 * 1. Fair win probability from score + clock + pregame spread (Brownian score margin).
 * 2. pm-AMM target reserves for a given price, so the keeper can compute the exact
 *    fee-free YES<->NO swap that moves the pool to fair value ("score shield").
 *
 * pm-AMM curve (Paradigm, Moallemi & Robinson 2024), with x = reserveYes, y = reserveNo,
 * L = L_eff and z = y - x:
 *     price P = Phi(z / L)
 *     y = z * Phi(z / L) + L * phi(z / L),   x = y - z
 * so every price maps to exactly one reserve point on the curve.
 */

import { SOCCER_SPORTS, canTie, isSoccer, type SoccerLeague, type Sport } from "./leagues";
import { SOCCER_STOPPAGE_SECS, goalRates, poissonHomeWin } from "./soccer";

// ---------- normal distribution ----------

export function phi(z: number): number {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

/** Standard normal CDF (Abramowitz-Stegun 7.1.26 via erf, |err| < 1.5e-7). */
export function capitalPhi(z: number): number {
  const t = 1 / (1 + 0.3275911 * (Math.abs(z) / Math.SQRT2));
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/** Inverse standard normal CDF (Acklam's algorithm, rel err ~1e-9). */
export function phiInv(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let q: number, r: number;
  if (p < pl) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - pl) {
    q = Math.sqrt(-2 * Math.log(1 - p));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  q = p - 0.5;
  r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

// ---------- sports ----------

export interface SportSpec {
  /** Regulation length in seconds. */
  regulationSecs: number;
  periods: number;
  periodSecs: number;
  overtimeSecs: number;
  /** Std-dev of the full-game final margin around its expectation (points). */
  sigma: number;
}

/** Two 45-minute halves plus an allowance for stoppage time. sigma is only used by the US sports. */
const SOCCER_SPEC: SportSpec = { regulationSecs: 5400 + SOCCER_STOPPAGE_SECS, periods: 2, periodSecs: 2700, overtimeSecs: 900, sigma: 1.7 };

export const SPORTS: Record<Sport, SportSpec> = {
  // NBA final-margin sd vs closing spread ~ 12 pts (Stern 1994; ~11.5-13 in modern samples).
  nba: { regulationSecs: 2880, periods: 4, periodSecs: 720, overtimeSecs: 300, sigma: 12 },
  // NFL final-margin sd vs closing spread ~ 13.5 pts.
  nfl: { regulationSecs: 3600, periods: 4, periodSecs: 900, overtimeSecs: 600, sigma: 13.5 },
  ...(Object.fromEntries(SOCCER_SPORTS.map((s) => [s, SOCCER_SPEC])) as Record<SoccerLeague, SportSpec>),
};

/** Seconds of play remaining, given period (1-based) and seconds left in that period. */
export function secondsRemaining(sport: Sport, period: number, clockSecs: number): number {
  const s = SPORTS[sport];
  if (period <= 0) return s.regulationSecs;
  // Stoppage time follows the last half, so the match is never "over" before the final whistle.
  if (isSoccer(sport)) return Math.max(0, s.periods - period) * s.periodSecs + clockSecs + SOCCER_STOPPAGE_SECS;
  if (period <= s.periods) return (s.periods - period) * s.periodSecs + clockSecs;
  return clockSecs; // overtime: only the current OT period remains
}

/** Parse "7:42", "0:38.4", "38.4" or ESPN "PT07M42.00S" into seconds. */
export function parseClock(clock: string | number | undefined | null): number {
  if (clock == null) return 0;
  if (typeof clock === "number") return Math.max(0, clock);
  const iso = /^PT(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(clock.trim());
  if (iso) return Number(iso[1] ?? 0) * 60 + Number(iso[2] ?? 0);
  const parts = clock.trim().split(":");
  if (parts.length === 2) return Number(parts[0]) * 60 + Number(parts[1]);
  const n = Number(clock);
  return Number.isFinite(n) ? n : 0;
}

export interface GameState {
  sport: Sport;
  homeScore: number;
  awayScore: number;
  /** Seconds of play remaining (see secondsRemaining). */
  secsLeft: number;
  /** Home team's pregame line, sportsbook convention: -3.5 = home favoured by 3.5. */
  homeSpread: number;
  /** Soccer: expected goals in the whole match (the over/under line). */
  total?: number;
  final?: boolean;
}

/** Probability the HOME team wins. A draw is not a home win. */
export function homeWinProb(g: GameState): number {
  const s = SPORTS[g.sport];
  const margin = g.homeScore - g.awayScore;
  if (g.final) return margin > 0 ? 1 : margin < 0 || canTie(g.sport) ? 0 : 0.5;
  // Fraction of a regulation game left; overtime keeps f small but positive.
  const f = Math.max(g.secsLeft, 0) / s.regulationSecs;
  if (isSoccer(g.sport)) {
    const r = goalRates(g.homeSpread, g.total);
    return poissonHomeWin(margin, r.home * f, r.away * f);
  }
  const drift = -g.homeSpread * f; // expected remaining home margin
  const sd = s.sigma * Math.sqrt(f);
  if (sd < 1e-6) return margin > 0 ? 1 : margin < 0 ? 0 : 0.5;
  // +0.5 continuity correction is not used: basketball ties go to overtime (~coin flip).
  return capitalPhi((margin + drift) / sd);
}

/** pm-AMM accepts seed prices 100..9900 bps. */
export function toSeedBps(p: number): number {
  return Math.round(Math.min(0.99, Math.max(0.01, p)) * 10_000);
}

/** Pregame probability from the spread alone. */
export function pregameHomeProb(sport: Sport, homeSpread: number, total?: number): number {
  return homeWinProb({ sport, homeScore: 0, awayScore: 0, secsLeft: SPORTS[sport].regulationSecs, homeSpread, total });
}

// ---------- pm-AMM curve ----------

export interface Reserves {
  /** YES reserve (YES = home team wins). */
  x: number;
  /** NO reserve. */
  y: number;
}

export function priceFromReserves(r: Reserves, lEff: number): number {
  return capitalPhi((r.y - r.x) / lEff);
}

/** The unique reserve point on the curve with price p. */
export function reservesAtPrice(p: number, lEff: number): Reserves {
  const z = lEff * phiInv(p);
  const y = z * capitalPhi(z / lEff) + lEff * phi(z / lEff);
  return { x: y - z, y };
}

export interface RebalancePlan {
  direction: "noToYes" | "yesToNo" | "none";
  /** Tokens paid into the pool (NO for noToYes, YES for yesToNo), same units as reserves. */
  amountIn: number;
  /** Tokens received from the pool. */
  amountOut: number;
  priceBefore: number;
  priceAfter: number;
  /**
   * Value captured at fair price (USDC units): what an arbitrageur would have taken.
   * = value(out) - value(in), each priced at the target probability.
   */
  capturedValue: number;
}

/**
 * Exact fee-free YES<->NO swap that moves the pool from its current price to `target`.
 * `maxIn` caps the swap by keeper inventory (the swap is then partial).
 */
export function planRebalance(r: Reserves, lEff: number, target: number, opts: { maxIn?: number; minMove?: number } = {}): RebalancePlan {
  return planRebalanceFromPrice(priceFromReserves(r, lEff), lEff, target, opts);
}

/**
 * Same as planRebalance but from a known pool price. On-chain, the pool price is
 * Phi((y-x)/L_acc) with L_acc = L0*sqrt(endTs - lastAccrualTs); accrual preserves price, so
 * after prepending `accrue` the pool sits at reservesAtPrice(p0, L_now). Plan with L_now.
 */
export function planRebalanceFromPrice(p0: number, lEff: number, target: number, opts: { maxIn?: number; minMove?: number } = {}): RebalancePlan {
  const minMove = opts.minMove ?? 0.0025;
  const none: RebalancePlan = { direction: "none", amountIn: 0, amountOut: 0, priceBefore: p0, priceAfter: p0, capturedValue: 0 };
  const t = Math.min(0.995, Math.max(0.005, target));
  if (Math.abs(t - p0) < minMove) return none;

  let tgt = reservesAtPrice(t, lEff);
  // Work relative to the pool's actual position (the curve is translation-invariant in z only
  // up to rounding; anchor to the current point to avoid drift).
  const cur = reservesAtPrice(p0, lEff);
  const dx = tgt.x - cur.x;
  const dy = tgt.y - cur.y;
  // YES price up  => YES leaves the pool (dx<0), NO enters (dy>0): noToYes.
  let direction: RebalancePlan["direction"] = dy > 0 ? "noToYes" : "yesToNo";
  let amountIn = direction === "noToYes" ? dy : dx;
  let amountOut = direction === "noToYes" ? -dx : -dy;

  if (opts.maxIn !== undefined && amountIn > opts.maxIn) {
    // Bisection on price for the largest move the inventory affords.
    let lo = p0, hi = t;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      const m = reservesAtPrice(mid, lEff);
      const inn = direction === "noToYes" ? m.y - cur.y : m.x - cur.x;
      if (inn > opts.maxIn) hi = mid; else lo = mid;
    }
    tgt = reservesAtPrice(lo, lEff);
    amountIn = direction === "noToYes" ? tgt.y - cur.y : tgt.x - cur.x;
    amountOut = direction === "noToYes" ? cur.x - tgt.x : cur.y - tgt.y;
    if (amountIn <= 0) return none;
  }

  const priceAfter = capitalPhi((tgt.y - tgt.x) / lEff);
  // Fair values: YES worth t, NO worth (1 - t).
  const capturedValue =
    direction === "noToYes" ? amountOut * t - amountIn * (1 - t) : amountOut * (1 - t) - amountIn * t;
  return { direction, amountIn, amountOut, priceBefore: p0, priceAfter, capturedValue };
}

/** L_eff = L0 * sqrt(T - t) (seconds). */
export function lEffAt(lZero: number, endTs: number, nowTs: number): number {
  return lZero * Math.sqrt(Math.max(endTs - nowTs, 0));
}
export * from "./replay";
export * from "./leagues";
export * from "./soccer";
export * from "./pools";
export * from "./rewind";
export * from "./memo";
