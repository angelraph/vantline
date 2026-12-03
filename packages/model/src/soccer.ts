/**
 * Soccer pricing. Goals for each side arrive as independent Poisson processes, so a market on
 * "home team wins" can be priced from the score, the time left and two pregame numbers:
 * the home side's expected goal margin and the expected total.
 */

/** Minutes of stoppage time assumed to be left in the match until the final whistle (seconds). */
export const SOCCER_STOPPAGE_SECS = 180;
/** Expected goals per match when no over/under line is available. */
export const DEFAULT_TOTAL_GOALS = 2.7;

/** Soccer clocks count up; everything else here works with seconds left in the current half. */
export function soccerHalfLeft(period: number, elapsedSecs: number): number {
  return Math.max(0, (period <= 1 ? 2700 : 5400) - elapsedSecs);
}

function poisson(lambda: number, max: number): number[] {
  const out = [Math.exp(-lambda)];
  for (let k = 1; k <= max; k++) out.push((out[k - 1] * lambda) / k);
  return out;
}

/** P(home finishes ahead) given the current margin and the goals still expected from each side. */
export function poissonHomeWin(margin: number, homeRate: number, awayRate: number): number {
  const N = 15;
  const h = poisson(Math.max(0, homeRate), N);
  const a = poisson(Math.max(0, awayRate), N);
  let p = 0;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) if (margin + i - j > 0) p += h[i] * a[j];
  return Math.min(1, p);
}

/** Expected goals for each side over a whole match. Neither side is ever given less than 0.15. */
export function goalRates(homeSpread: number, total = DEFAULT_TOTAL_GOALS): { home: number; away: number } {
  const margin = -homeSpread;
  return { home: Math.max(0.15, (total + margin) / 2), away: Math.max(0.15, (total - margin) / 2) };
}

/** American odds ("+205", -135) to the implied probability, vig included. */
export function impliedProb(odds: string | number | undefined | null): number | undefined {
  if (odds == null || odds === "") return undefined;
  if (/^even$/i.test(String(odds))) return 0.5;
  const n = Number(odds);
  if (!Number.isFinite(n) || n === 0) return undefined;
  return n > 0 ? 100 / (n + 100) : -n / (-n + 100);
}

/** Home line in goals that makes the model agree with a three-way moneyline (bisection). */
export function spreadFromMoneyline(
  odds: { home: string | number | undefined; draw: string | number | undefined; away: string | number | undefined },
  total = DEFAULT_TOTAL_GOALS,
): number | undefined {
  const [h, d, a] = [impliedProb(odds.home), impliedProb(odds.draw), impliedProb(odds.away)];
  if (h === undefined || d === undefined || a === undefined) return undefined;
  const target = h / (h + d + a);
  let lo = -4, hi = 4; // a lower spread means a stronger home side
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const r = goalRates(mid, total);
    if (poissonHomeWin(0, r.home, r.away) > target) lo = mid; else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 100) / 100;
}
