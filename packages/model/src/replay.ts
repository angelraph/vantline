import { phi, phiInv, planRebalanceFromPrice } from "./index";

/**
 * Replays a game's verified score updates through the pm-AMM curve twice:
 *
 *  - Shield off: after each score the pool still shows the old price. A sniper buys the side
 *    that just became more likely with USDC (paying the USDC-leg fee) and moves the pool as far
 *    as is profitable for them. What they take is a direct loss to liquidity providers.
 *  - Shield on: the transaction that records the score moves the pool to fair value with a
 *    fee-free YES/NO swap. The same value is captured by the keeper instead of a sniper.
 *
 * Everything else (regular traders, liquidity decay) is identical in both runs, so the
 * difference between them is exactly the value the shield keeps for LPs.
 */

export interface ReplayUpdate {
  ts: number;
  /** Fair home-win probability after this update, 0..1. */
  fair: number;
  label?: string;
  /**
   * The feed has a hole before this update (keeper offline, missed period). Both pools are reset
   * to fair and nothing is counted, so outages don't inflate either side.
   */
  reset?: boolean;
}

export interface ReplayInput {
  depositUsdc: number;
  openTs: number;
  endTs: number;
  /** Pool price when the replay starts. */
  startPrice: number;
  updates: ReplayUpdate[];
  /** USDC-leg trading fee paid by a sniper (pm-AMM: 2%). */
  feeRate?: number;
}

export interface ReplayStep {
  ts: number;
  fair: number;
  /** Pool price right before the update, shield off. */
  offBefore: number;
  /** Pool price after the sniper, shield off. */
  offAfter: number;
  sniperProfit: number;
  shieldCaptured: number;
  label?: string;
}

export interface ReplayResult {
  depositUsdc: number;
  updates: number;
  jumps: number;
  /** Updates skipped because the feed had a hole before them. */
  holes: number;
  /** USDC taken from LPs by snipers with the shield off. */
  lostToSnipers: number;
  /** USDC captured by the shield with the shield on (kept for LPs). */
  recaptured: number;
  /** Fees snipers paid (go to the DAO / market creator, not to LPs). */
  sniperFees: number;
  /** Average gap between pool and fair price in the moment after each score, shield off / on. */
  avgStaleGapOff: number;
  avgStaleGapOn: number;
  steps: ReplayStep[];
}

const clamp = (p: number) => Math.min(0.995, Math.max(0.005, p));

/** USDC value of the pool per unit of L at price p: x*p + y*(1-p) = L * phi(PhiInv(p)). */
export function valuePerL(p: number): number {
  return phi(phiInv(clamp(p)));
}

/** Liquidity parameter right now, for a pool seeded with `depositUsdc` at `openPrice`. */
export function lAt(depositUsdc: number, openPrice: number, openTs: number, endTs: number, ts: number): number {
  const lOpen = depositUsdc / valuePerL(openPrice);
  const left = Math.max(endTs - ts, 60);
  return lOpen * Math.sqrt(left / Math.max(endTs - openTs, 60));
}

/**
 * The sniper's best trade from pool price p0 when the fair price is `fair`: they mint USDC into
 * YES+NO and swap the unwanted side into the pool. Profit = value at fair minus USDC spent, minus
 * the fee on the USDC leg. Returns the price they stop at and their profit.
 */
export function bestSnipe(p0: number, fair: number, l: number, feeRate: number): { price: number; profit: number; fee: number } {
  const t = clamp(fair);
  let best = { price: p0, profit: 0, fee: 0 };
  if (Math.abs(t - p0) < 1e-6) return best;
  const N = 240;
  for (let i = 1; i <= N; i++) {
    const q = p0 + ((t - p0) * i) / N;
    const plan = planRebalanceFromPrice(p0, l, q, { minMove: 0 });
    if (plan.direction === "none") continue;
    // Gross profit valued at the true fair price t (not at q).
    const gross = plan.direction === "noToYes" ? plan.amountOut * t - plan.amountIn * (1 - t) : plan.amountOut * (1 - t) - plan.amountIn * t;
    const fee = feeRate * plan.amountIn;
    const profit = gross - fee;
    if (profit > best.profit) best = { price: plan.priceAfter, profit, fee };
  }
  return best;
}

export function replayGame(input: ReplayInput): ReplayResult {
  const fee = input.feeRate ?? 0.02;
  let off = clamp(input.startPrice);
  let on = clamp(input.startPrice);
  const steps: ReplayStep[] = [];
  let lost = 0, rec = 0, fees = 0, gapOff = 0, gapOn = 0, jumps = 0, holes = 0;

  for (const u of input.updates) {
    const l = lAt(input.depositUsdc, input.startPrice, input.openTs, input.endTs, u.ts);
    const t = clamp(u.fair);
    if (u.reset) {
      holes++;
      off = on = t;
      continue;
    }
    // Price shown in the window right after the score: stale until a sniper trades (off),
    // already moved by the score transaction itself (on).
    gapOff += Math.abs(t - off);

    const snipe = bestSnipe(off, t, l, fee);
    const shield = planRebalanceFromPrice(on, l, t, { minMove: 0.0025 });
    if (snipe.profit > 0 || shield.capturedValue > 0) jumps++;

    steps.push({ ts: u.ts, fair: t, offBefore: off, offAfter: snipe.price, sniperProfit: snipe.profit, shieldCaptured: Math.max(0, shield.capturedValue), label: u.label });
    lost += snipe.profit;
    fees += snipe.fee;
    rec += Math.max(0, shield.capturedValue);
    off = snipe.price;
    if (shield.direction !== "none") on = shield.priceAfter;
    gapOn += Math.abs(t - on);
  }

  const n = Math.max(input.updates.length - holes, 1);
  return {
    depositUsdc: input.depositUsdc,
    updates: input.updates.length,
    jumps,
    holes,
    lostToSnipers: lost,
    recaptured: rec,
    sniperFees: fees,
    avgStaleGapOff: gapOff / n,
    avgStaleGapOn: gapOn / n,
    steps,
  };
}
