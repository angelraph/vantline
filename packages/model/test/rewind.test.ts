import { describe, expect, it } from "vitest";
import { REWIND, packEvents, rewindClock, rewindCommitText, rewindFair, rewindResults, rewindScoreAt, rewindScript, rewindTimeOf, unpackEvents } from "../src";

const meta = { gameId: "1", date: "20261201", home: "HOM", away: "AWY", homeSpread: -2 };
const plays = () => {
  const out = [{ period: 3, clockSecs: 0, home: 80, away: 82 }, { period: 4, clockSecs: 500, home: 82, away: 82 }];
  let h = 82, a = 82;
  for (let i = 0; i < 14; i++) {
    if (i % 2) h += 2; else a += i % 4 ? 2 : 3;
    out.push({ period: 4, clockSecs: 470 - i * 33.4, home: h, away: a });
  }
  out.push({ period: 4, clockSecs: 0, home: h + 5, away: a });
  return out;
};

describe("rewind", () => {
  it("maps the game clock to wall time and back", () => {
    for (const c of [480, 301, 60, 0]) expect(rewindClock(rewindTimeOf(c, 1000), 1000)).toBeCloseTo(c, 6);
    expect(rewindClock(990, 1000)).toBe(480);
    expect(rewindClock(99_999, 1000)).toBe(0);
  });
  it("builds a script that starts at the score before the replay window", () => {
    const s = rewindScript(meta, plays())!;
    expect(s.events[0]).toEqual({ c: REWIND.gameSecs, h: 82, a: 82 });
    expect(s.events.at(-1)!.c).toBe(0);
    expect(unpackEvents(packEvents(s.events))).toEqual(s.events);
    expect(rewindScoreAt(s.events, 480)).toEqual(s.events[0]);
    expect(rewindScoreAt(s.events, 0)).toEqual(s.events.at(-1));
  });
  it("skips overtime, blowouts and corrected scores", () => {
    expect(rewindScript(meta, [...plays(), { period: 5, clockSecs: 10, home: 120, away: 119 }])).toBeNull();
    expect(rewindScript(meta, plays().map((p) => ({ ...p, home: p.home + 20 })))).toBeNull();
    const bad = plays();
    bad[6].away -= 4;
    expect(rewindScript(meta, bad)).toBeNull();
  });
  it("commits to every field", () => {
    const base = { gameId: "1", date: "d", home: "H", away: "A", events: "480,1,2", salt: "s" };
    const seen = new Set([rewindCommitText(base), ...Object.keys(base).map((k) => rewindCommitText({ ...base, [k]: "x" }))]);
    expect(seen.size).toBe(7);
  });
  it("prices a decided game at the edges", () => {
    expect(rewindFair({ h: 100, a: 99 }, 0, 0)).toBe(1);
    expect(rewindFair({ h: 100, a: 100 }, 240, 0)).toBeCloseTo(0.5);
  });
  it("counts cash outs and unclaimed winning shares", () => {
    const r = rewindResults([
      { wallet: "a", usdc: -10e6, yes: 18e6, no: 0 },
      { wallet: "a", usdc: 5e6, yes: -8e6, no: 0 },
      { wallet: "b", usdc: -10e6, yes: 0, no: 22e6 },
    ], true);
    expect(r).toEqual([{ wallet: "a", pnl: 5e6 }, { wallet: "b", pnl: -10e6 }]);
  });
});
