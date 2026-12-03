import { describe, expect, it } from "vitest";
import { bestSnipe, lAt, replayGame, valuePerL } from "../src/index";

const base = { depositUsdc: 100, openTs: 0, endTs: 10_000 };

describe("replay", () => {
  it("prices a fresh pool at the deposit", () => {
    const l = lAt(100, 0.5, 0, 10_000, 0);
    expect(l * valuePerL(0.5)).toBeCloseTo(100, 6);
  });

  it("gives a sniper nothing when the pool is already fair", () => {
    const l = lAt(100, 0.6, 0, 10_000, 1000);
    expect(bestSnipe(0.6, 0.6, l, 0.02).profit).toBe(0);
  });

  it("lets the fee absorb tiny moves", () => {
    const l = lAt(100, 0.5, 0, 10_000, 1000);
    expect(bestSnipe(0.5, 0.505, l, 0.02).profit).toBe(0);
  });

  it("loses more to snipers on bigger jumps", () => {
    const l = lAt(100, 0.5, 0, 10_000, 1000);
    const small = bestSnipe(0.5, 0.6, l, 0.02).profit;
    const big = bestSnipe(0.5, 0.8, l, 0.02).profit;
    expect(small).toBeGreaterThan(0);
    expect(big).toBeGreaterThan(small);
  });

  it("recaptures at least what snipers would take, and keeps the pool closer to fair", () => {
    const updates = [0.55, 0.62, 0.48, 0.7, 0.66, 0.85, 0.93].map((fair, i) => ({ ts: 1000 + i * 1000, fair }));
    const r = replayGame({ ...base, startPrice: 0.5, updates });
    expect(r.lostToSnipers).toBeGreaterThan(0);
    expect(r.recaptured).toBeGreaterThanOrEqual(r.lostToSnipers);
    expect(r.avgStaleGapOn).toBeLessThan(r.avgStaleGapOff);
  });

  it("does nothing on a flat game", () => {
    const r = replayGame({ ...base, startPrice: 0.5, updates: [1, 2, 3].map((i) => ({ ts: i * 1000, fair: 0.5 })) });
    expect(r.lostToSnipers).toBe(0);
    expect(r.recaptured).toBe(0);
  });
});
