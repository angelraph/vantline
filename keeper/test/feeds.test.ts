import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCbs, parseCbsStatus } from "../src/feeds/cbs";
import { parseEspn, parseEspnSpread } from "../src/feeds/espn";
import { ConsensusBook } from "../src/consensus";
import type { FeedGame } from "../src/feeds/types";

const fixture = (f: string) => readFileSync(join(__dirname, f), "utf8");

describe("ESPN parser (live fixture)", () => {
  const games = parseEspn("nba", JSON.parse(fixture("espn-live.json")), 0);
  it("parses every event with canonical keys", () => {
    expect(games.length).toBe(11);
    const det = games.find((g) => g.home === "DET")!;
    expect(det.key).toBe("nba:20261202:MEM@DET");
    expect(det.status).toBe("live");
    expect(det.period).toBe(1);
    expect(det.providerId).toBe("401910076");
  });
  it("orients the spread to the home team", () => {
    expect(parseEspnSpread("DET -3.5", "DET", "MEM")).toBe(-3.5);
    expect(parseEspnSpread("DEN -8.5", "PHI", "DEN")).toBe(8.5);
    expect(parseEspnSpread("EVEN", "A", "B")).toBe(0);
  });
});

describe("CBS parser (live fixture)", () => {
  const games = parseCbs("nba", fixture("cbs-live.html"), 0);
  it("parses cards with the same keys as ESPN", () => {
    const espnKeys = new Set(parseEspn("nba", JSON.parse(fixture("espn-live.json")), 0).map((g) => g.key));
    expect(games.length).toBe(11);
    for (const g of games) expect(espnKeys.has(g.key)).toBe(true);
    const phi = games.find((g) => g.key === "nba:20261202:DEN@PHI")!;
    expect(phi.status).toBe("live");
    expect(phi.homeScore).toBe(2);
    expect(phi.awayScore).toBe(0);
    expect(phi.period).toBe(1);
    expect(phi.clockSecs).toBe(689);
  });
  it("parses status strings", () => {
    expect(parseCbsStatus("Halftime", "ingame")).toEqual({ status: "live", period: 2, clockSecs: 0 });
    expect(parseCbsStatus("End 3rd", "ingame").period).toBe(3);
    expect(parseCbsStatus("2OT 0:44.2", "ingame")).toEqual({ status: "live", period: 6, clockSecs: 44.2 });
    expect(parseCbsStatus("Final/OT", "postgame").status).toBe("final");
  });
});

const obs = (source: "espn" | "cbs", p: Partial<FeedGame>): FeedGame => ({
  source, sport: "nba", key: "k", home: "H", away: "A", homeScore: 0, awayScore: 0,
  status: "live", period: 1, clockSecs: 600, seenAt: 1000, ...p,
});

describe("consensus", () => {
  it("takes the most advanced source as fast and records agreement", () => {
    const b = new ConsensusBook();
    b.ingest([obs("espn", { homeScore: 4, awayScore: 2 }), obs("cbs", { homeScore: 2, awayScore: 2 })]);
    let c = b.get("k", 1000)!;
    expect(c.fast.source).toBe("espn");
    expect(c.sources).toBe(1);
    b.ingest([obs("cbs", { homeScore: 4, awayScore: 2 })]);
    c = b.get("k", 1000)!;
    expect(c.sources).toBe(3);
  });
  it("finalizes only when both sources agree on a non-tied final", () => {
    const b = new ConsensusBook(2);
    b.ingest([obs("espn", { status: "final", homeScore: 101, awayScore: 99 })]);
    expect(b.get("k", 1000)!.final).toBeNull();
    b.ingest([obs("cbs", { status: "final", homeScore: 101, awayScore: 98 })]);
    expect(b.get("k", 1000)!.finalConflict).toBe(true);
    b.ingest([obs("cbs", { status: "final", homeScore: 101, awayScore: 99 })]);
    expect(b.get("k", 1000)!.final).toEqual({ homeScore: 101, awayScore: 99, sources: 3 });
  });
  it("ignores stale observations", () => {
    const b = new ConsensusBook(2, 5000);
    b.ingest([obs("espn", { homeScore: 10, seenAt: 0 })]);
    expect(b.get("k", 10_000)).toBeNull();
  });
});

describe("CBS NFL layout (captured pages)", () => {
  it("reads every final with its score", () => {
    const games = parseCbs("nfl", fixture("cbs-nfl-final.html"), 0);
    expect(games.length).toBe(16);
    expect(games.every((g) => g.status === "final" && g.homeScore + g.awayScore > 0)).toBe(true);
    const g = games.find((x) => x.key === "nfl:20261125:GB@LAR")!;
    expect([g.away, g.awayScore, g.home, g.homeScore]).toEqual(["GB", 13, "LAR", 26]);
  });
  it("reads scheduled games and matches ESPN's team codes", () => {
    const games = parseCbs("nfl", fixture("cbs-nfl-pregame.html"), 0);
    expect(games.length).toBe(14);
    expect(games.every((g) => g.status === "scheduled")).toBe(true);
    const keys = games.map((g) => g.key);
    expect(keys).toContain("nfl:20261206:JAX@CHI");
    expect(keys).toContain("nfl:20261206:WSH@TEN");
  });
});

describe("delays and unreadable statuses", () => {
  it("does not treat a delay as a cancellation", () => {
    expect(parseCbsStatus("Delayed", "ingame").status).toBe("live");
    expect(parseCbsStatus("Delayed", "pregame").status).toBe("scheduled");
    expect(parseCbsStatus("Postponed", "pregame").status).toBe("cancelled");
  });
  it("never prices from a live observation without a period", () => {
    const b = new ConsensusBook();
    b.ingest([obs("espn", { homeScore: 98, awayScore: 99, period: 4, clockSecs: 20 }), obs("cbs", { homeScore: 100, awayScore: 99, period: 0, clockSecs: 0 })]);
    expect(b.get("k", 1000)!.fast.source).toBe("espn");
  });
});
