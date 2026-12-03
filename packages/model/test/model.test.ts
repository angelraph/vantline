import { describe, expect, it } from "vitest";
import * as sdk from "@pm-amm/sdk/math";
import { capitalPhi, homeWinProb, parseClock, phiInv, planRebalance, poolGameId, poolMarketSecs, poolName, poolPayout, poolProblem, pregameHomeProb, priceFromReserves, reservesAtPrice, secondsRemaining, soccerHalfLeft, spreadFromMoneyline, toSeedBps } from "../src/index";

describe("normal distribution", () => {
  it("matches the pm-AMM SDK cdf / inverse", () => {
    for (const z of [-3, -1.5, -0.3, 0, 0.7, 2.2]) {
      expect(capitalPhi(z)).toBeCloseTo(sdk.capitalPhi(z), 6);
    }
    for (const p of [0.01, 0.1, 0.37, 0.5, 0.8, 0.99]) {
      // SDK uses a coarser tail approximation (~1.5e-4 at p=0.01); ours is Acklam (~1e-9).
      expect(phiInv(p)).toBeCloseTo(sdk.phiInv(p), 3);
      expect(capitalPhi(phiInv(p))).toBeCloseTo(p, 6);
    }
  });
});

describe("clock", () => {
  it("parses common formats", () => {
    expect(parseClock("7:42")).toBe(462);
    expect(parseClock("0:38.4")).toBeCloseTo(38.4);
    expect(parseClock("38.4")).toBeCloseTo(38.4);
    expect(parseClock("PT07M42.00S")).toBe(462);
  });
  it("computes NBA seconds remaining", () => {
    expect(secondsRemaining("nba", 1, 720)).toBe(2880);
    expect(secondsRemaining("nba", 3, 300)).toBe(720 + 300);
    expect(secondsRemaining("nba", 5, 120)).toBe(120); // OT
  });
});

describe("win probability", () => {
  it("pregame favourite is above 50% and roughly matches market conversions", () => {
    const p = pregameHomeProb("nba", -7.5);
    expect(p).toBeGreaterThan(0.7);
    expect(p).toBeLessThan(0.8); // -7.5 NBA ~ 73-76% moneyline-implied
    expect(pregameHomeProb("nba", 0)).toBeCloseTo(0.5, 6);
    expect(pregameHomeProb("nba", 3)).toBeLessThan(0.5);
  });
  it("a lead is worth more as the clock runs down", () => {
    const base = { sport: "nba" as const, homeScore: 100, awayScore: 94, homeSpread: 0 };
    const early = homeWinProb({ ...base, secsLeft: 2000 });
    const late = homeWinProb({ ...base, secsLeft: 60 });
    expect(late).toBeGreaterThan(early);
    expect(late).toBeGreaterThan(0.95);
  });
  it("is symmetric and resolves at the buzzer", () => {
    const g = { sport: "nba" as const, homeScore: 50, awayScore: 55, secsLeft: 900, homeSpread: 0 };
    const p = homeWinProb(g);
    expect(homeWinProb({ ...g, homeScore: 55, awayScore: 50 })).toBeCloseTo(1 - p, 6);
    expect(homeWinProb({ ...g, final: true })).toBe(0);
    expect(homeWinProb({ ...g, secsLeft: 0 })).toBe(0);
  });
  it("clamps seed bps to pm-AMM range", () => {
    expect(toSeedBps(0.999)).toBe(9900);
    expect(toSeedBps(0.0001)).toBe(100);
    expect(toSeedBps(0.6234)).toBe(6234);
  });
});

describe("pm-AMM curve + rebalance", () => {
  const L = 5_000;

  it("reserve point round-trips price and agrees with SDK pricing", () => {
    for (const p of [0.05, 0.3, 0.5, 0.72, 0.97]) {
      const r = reservesAtPrice(p, L);
      expect(priceFromReserves(r, L)).toBeCloseTo(p, 6);
      expect(sdk.priceFromReserves(r.x, r.y, L)).toBeCloseTo(p, 5);
      expect(r.x).toBeGreaterThan(0);
      expect(r.y).toBeGreaterThan(0);
    }
  });

  it("plan output agrees with the SDK swap estimator (pure YES<->NO path)", () => {
    const r = reservesAtPrice(0.5, L);
    const plan = planRebalance(r, L, 0.62);
    expect(plan.direction).toBe("noToYes");
    expect(plan.priceAfter).toBeCloseTo(0.62, 5);
    // SDK estimator: putting `amountIn` NO into the pool buys YES ("yes" side).
    const est = sdk.estimateSwapOutput(r.x, r.y, L, plan.amountIn, "yes");
    expect(est.priceAfter).toBeCloseTo(0.62, 2);
  });

  it("captures positive value when moving a stale price to fair", () => {
    const r = reservesAtPrice(0.5, L);
    const up = planRebalance(r, L, 0.62);
    const down = planRebalance(r, L, 0.4);
    expect(up.capturedValue).toBeGreaterThan(0);
    expect(down.direction).toBe("yesToNo");
    expect(down.capturedValue).toBeGreaterThan(0);
  });

  it("respects inventory caps with a partial move", () => {
    const r = reservesAtPrice(0.5, L);
    const full = planRebalance(r, L, 0.7);
    const capped = planRebalance(r, L, 0.7, { maxIn: full.amountIn / 3 });
    expect(capped.amountIn).toBeLessThanOrEqual(full.amountIn / 3 + 1e-6);
    expect(capped.priceAfter).toBeGreaterThan(0.5);
    expect(capped.priceAfter).toBeLessThan(0.7);
  });

  it("does nothing for sub-threshold moves", () => {
    const r = reservesAtPrice(0.5, L);
    expect(planRebalance(r, L, 0.501).direction).toBe("none");
  });
});

describe("exact quantiles", () => {
  it("phiInv hits known values", () => {
    expect(phiInv(0.01)).toBeCloseTo(-2.3263478740408408, 7);
    expect(phiInv(0.975)).toBeCloseTo(1.959963984540054, 7);
  });
});

describe("soccer", () => {
  const at = (period: number, clockSecs: number, homeScore: number, awayScore: number) =>
    homeWinProb({ sport: "epl", homeScore, awayScore, homeSpread: -0.5, total: 2.7, secsLeft: secondsRemaining("epl", period, clockSecs) });

  it("recovers the price the odds came from", () => {
    const odds = { home: "+235", draw: 285, away: "+105" };
    const [h, d, a] = [100 / 335, 100 / 385, 100 / 205];
    const spread = spreadFromMoneyline(odds, 3.5)!;
    expect(pregameHomeProb("epl", spread, 3.5)).toBeCloseTo(h / (h + d + a), 2);
    expect(spread).toBeGreaterThan(0);
  });
  it("counts a draw as a loss for the home side", () => {
    expect(homeWinProb({ sport: "epl", homeScore: 1, awayScore: 1, secsLeft: 0, homeSpread: 0, final: true })).toBe(0);
    expect(homeWinProb({ sport: "nfl", homeScore: 20, awayScore: 20, secsLeft: 0, homeSpread: 0, final: true })).toBe(0);
    expect(at(2, 0, 1, 1)).toBeLessThan(0.07);
  });
  it("lets a level match drift towards a draw, and a lead towards certainty", () => {
    expect(at(1, 2700, 0, 0)).toBeGreaterThan(at(2, 2700, 0, 0));
    expect(at(2, 2700, 0, 0)).toBeGreaterThan(at(2, 600, 0, 0));
    expect(at(2, 600, 1, 0)).toBeGreaterThan(at(1, 2700, 1, 0));
    expect(at(2, 0, 1, 0)).toBeLessThan(1);
  });
  it("turns the count-up clock into time left", () => {
    expect(soccerHalfLeft(1, 600)).toBe(2100);
    expect(soccerHalfLeft(2, 5400)).toBe(0);
    expect(secondsRemaining("epl", 1, 2700)).toBe(5580);
  });
});

describe("user-funded pools", () => {
  const want = { keeper: "K", usdcMint: "U", startTs: 10_000, sport: "epl" as const };
  const ok = { resolver: "K", collateralMint: "U", commitEndTs: 9_940, marketEndTs: 9_940 + poolMarketSecs("epl"), lpBps: 0, allowlistLen: 0, voidGraceSecs: 86_400 };
  it("accepts a fair pool and names what is wrong with the others", () => {
    expect(poolProblem(ok, want)).toBeNull();
    for (const bad of [{ resolver: "X" }, { collateralMint: "X" }, { commitEndTs: 10_001 }, { lpBps: 5000 }, { allowlistLen: 1 }, { marketEndTs: 10_000 }, { voidGraceSecs: 30 * 86_400 }])
      expect(poolProblem({ ...ok, ...bad }, want)).toBeTruthy();
  });
  it("keeps the game id in the name", () => {
    expect(poolGameId(poolName({ home: "TOT", away: "FUL", sport: "epl", gameId: "401878749" }))).toBe("401878749");
    expect(poolGameId("TOT beats FUL? EPL 12/03")).toBeNull();
  });
  it("splits the whole pot among the winners", () => {
    expect(poolPayout(6, 0, 4)).toBe(10);
    expect(poolPayout(5, 5, 10)).toBe(10);
    expect(poolPayout(6, 6, 4, true)).toBe(10);
  });
});
