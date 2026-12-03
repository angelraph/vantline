import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConsensusBook } from "../src/consensus";
import { parseCbs, parseCbsSoccerStatus } from "../src/feeds/cbs";
import { parseEspn } from "../src/feeds/espn";
import { SoccerPoller } from "../src/soccer-poll";
import type { FeedGame } from "../src/feeds/types";

const file = (f: string) => readFileSync(join(__dirname, f), "utf8");
const espn = parseEspn("epl", JSON.parse(file("espn-soccer.json")));
const cbs = parseCbs("epl", file("cbs-soccer.html"));

describe("soccer feeds", () => {
  it("pairs the same match across sources, with the score the right way round", () => {
    expect(espn.map((g) => g.key).sort()).toEqual(cbs.map((g) => g.key).sort());
    const city = [espn, cbs].map((l) => l.find((g) => g.key === "epl:20261202:LEE@MNC")!);
    for (const g of city) expect([g.status, g.homeScore, g.awayScore]).toEqual(["final", 2, 0]);
  });
  it("turns the three-way odds into a goal line", () => {
    const g = espn.find((x) => x.key.endsWith("COV@MAN"))!;
    expect(g.total).toBe(3.5);
    expect(g.homeSpread).toBeLessThan(-0.8);
  });
  it("accepts a drawn final", () => {
    const book = new ConsensusBook();
    book.ingest([...espn, ...cbs]);
    const c = book.get("epl:20261202:NFO@HUL")!;
    expect(c.final).toMatchObject({ homeScore: 1, awayScore: 1, sources: 3 });
  });
  it("only calls a match final after 90 minutes, not after extra time", () => {
    expect(parseCbsSoccerStatus("FT", "soccer postgame")).toBe("final");
    expect(parseCbsSoccerStatus("AET", "soccer postgame")).toBe("live");
    expect(parseCbsSoccerStatus("67'", "soccer ingame")).toBe("live");
    expect(parseCbsSoccerStatus("Postponed", "soccer pregame")).toBe("cancelled");
  });
  it("reads busy pages often and quiet pages rarely", async () => {
    const asked: string[] = [];
    const get = async (sport: any, ymd: string) => {
      asked.push(`${sport}:${ymd}`);
      return sport === "epl" ? [{ status: "live" } as FeedGame] : [];
    };
    const p = new SoccerPoller("espn", get, () => {}, () => {}, ["epl", "laliga"]);
    await p.poll();
    expect(asked).toHaveLength(4);
    const soon = p.due(Date.now() + 5000);
    expect(new Set(soon.map((x) => x.sport))).toEqual(new Set(["epl"]));
  });
});
