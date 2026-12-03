import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { beforeEach, describe, expect, it } from "vitest";
import { ConsensusBook } from "../src/consensus";
import { Engine, type GameRecord } from "../src/engine";
import type { FeedGame } from "../src/feeds/types";

const KEY = "nba:20261202:MIN@LAC";
const MARKET = PublicKey.unique().toBase58();
const T0 = Math.floor(Date.now() / 1000);

const record = (p: Partial<GameRecord>): GameRecord => ({
  key: KEY, gameId: "401910084", sport: "nba", home: "LAC", away: "MIN", startTs: T0 - 9000, homeSpread: 0,
  market: MARKET, marketEndTs: T0 - 10, seq: 5, lastHome: 70, lastAway: 60, lastPeriod: 3, lastFairBps: 8000,
  status: "live", lvrCaptured: 0, rebalances: 0, ...p,
});
const feed = (source: "espn" | "cbs", p: Partial<FeedGame>): FeedGame => ({
  source, sport: "nba", key: KEY, home: "LAC", away: "MIN", homeScore: 70, awayScore: 60, status: "live", period: 3,
  clockSecs: 100, seenAt: Date.now(), ...(source === "espn" ? { providerId: "401910084", startTs: T0 - 9000 } : {}), ...p,
});

let dir: string;
let calls: string[];
let chain: any;
let logs: string[];
const file = () => join(dir, "games-devnet.json");
const saved = (): GameRecord => JSON.parse(readFileSync(file(), "utf8"))[KEY];
const seed = (g: GameRecord) => writeFileSync(file(), JSON.stringify({ [KEY]: g }));
const engine = (book: ConsensusBook) =>
  new Engine(chain, book, {
    dataDir: dir, liquidityUsdc: 100, inventoryUsdc: 25, leadSecs: 5400, marketSecsAfterStart: 11_700, challengeSecs: 1800,
    dryRun: false, log: (m) => logs.push(m),
  });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "vantline-"));
  calls = [];
  logs = [];
  const note = (n: string, v: any = `sig-${n}`) => async () => (calls.push(n), v);
  chain = {
    cfg: { cluster: "devnet" }, feedProgram: {}, keeper: { publicKey: PublicKey.unique() },
    pm: {
      fetchMarket: async () => ({ resolved: false }),
      send: { resolveMarket: note("resolve"), createMarket: note("create", { marketPda: MARKET, signature: "s" }), swap: note("swap") },
    },
    recoverSettled: async () => (calls.push("recover"), { residualsSig: "r", claimSig: "c", errors: [] }),
    ixFinalize: async () => ({}), ixMemo: () => ({}), ixSetMarket: async () => ({}), send: note("send"),
    initGame: async () => PublicKey.unique(), usdcBalance: async () => 1e9, findOwnMarket: async () => null,
    outcomeBalances: async () => ({ yes: 1, no: 1, usdc: 1e9 }), fetchGame: async () => null,
  };
});

describe("settlement", () => {
  it("settles and collects after the feeds have moved on to another day", async () => {
    seed(record({ status: "final", winner: "home", finalTs: T0 - 2000 }));
    await engine(new ConsensusBook()).tick(T0);
    expect(calls).toEqual(["resolve", "recover"]);
    expect(saved().status).toBe("resolved");
  });
  it("still collects when the resolve landed but its confirmation was lost", async () => {
    chain.pm.fetchMarket = async () => ({ resolved: true });
    seed(record({ status: "final", winner: "home", finalTs: T0 - 2000 }));
    await engine(new ConsensusBook()).tick(T0);
    expect(calls).toEqual(["recover"]);
  });
  it("waits for the challenge window", async () => {
    seed(record({ status: "final", winner: "home", finalTs: T0 - 100 }));
    await engine(new ConsensusBook()).tick(T0);
    expect(calls).toEqual([]);
  });
  it("does not settle against feeds that now name the other winner", async () => {
    seed(record({ status: "final", winner: "home", finalTs: T0 - 2000 }));
    const book = new ConsensusBook();
    const f = { status: "final" as const, homeScore: 99, awayScore: 100 };
    book.ingest([feed("espn", f), feed("cbs", f)]);
    await engine(book).tick(T0);
    expect(calls).toEqual([]);
  });
  it("picks up a final that is already on chain", async () => {
    seed(record({}));
    chain.send = async () => { throw Object.assign(new Error("Simulation failed"), { logs: ["Error Code: GameClosed"] }); };
    chain.fetchGame = async () => ({ status: 2, seq: 9, homeScore: 122, awayScore: 124, finalTs: T0 - 50 });
    const book = new ConsensusBook();
    const f = { status: "final" as const, homeScore: 122, awayScore: 124 };
    book.ingest([feed("espn", f), feed("cbs", f)]);
    await engine(book).tick(T0);
    expect(saved()).toMatchObject({ status: "final", winner: "away", seq: 9 });
  });
  it("asks for the date of an unsettled game the feeds dropped", () => {
    seed(record({}));
    expect(engine(new ConsensusBook()).missingDates(T0)).toEqual([{ sport: "nba", ymd: "20261202" }]);
  });
});

describe("opening a market", () => {
  const soon = { status: "scheduled" as const, homeScore: 0, awayScore: 0, period: 0, startTs: T0 + 600 };
  it("adopts a market whose confirmation was lost instead of paying for a second one", async () => {
    let tries = 0;
    chain.pm.send.createMarket = async () => { tries++; throw new Error("block height exceeded"); };
    const book = new ConsensusBook();
    book.ingest([feed("espn", soon)]);
    const e = engine(book);
    await e.tick(T0);
    chain.findOwnMarket = async () => ({ market: MARKET, endTs: T0 + 9999 });
    (e as any).backoff.clear();
    await e.tick(T0);
    expect(tries).toBe(1);
    expect(saved().market).toBe(MARKET);
  });
  it("retries the market link without creating again", async () => {
    let fail = true;
    chain.send = async () => { if (fail) throw new Error("429"); calls.push("send"); return "s"; };
    const book = new ConsensusBook();
    book.ingest([feed("espn", soon)]);
    const e = engine(book);
    await e.tick(T0);
    expect(saved().setup).toEqual({});
    fail = false;
    (e as any).backoff.clear();
    chain.pm.fetchMarket = async () => null;
    await e.tick(T0);
    expect(calls).toEqual(["create", "send"]);
    expect(saved().setup).toBeUndefined();
  });
  it("waits quietly when the wallet is short of USDC", async () => {
    chain.usdcBalance = async () => 1e6;
    const book = new ConsensusBook();
    book.ingest([feed("espn", soon)]);
    await engine(book).tick(T0);
    expect(calls).toEqual([]);
    expect(logs.join()).toContain("needs 150 USDC");
  });
});

describe("live retries and saved state", () => {
  it("retries a live game within seconds", async () => {
    seed(record({}));
    chain.pm.fetchMarket = async () => { throw new Error("429"); };
    const book = new ConsensusBook();
    book.ingest([feed("espn", { homeScore: 72 })]);
    const e = engine(book);
    await e.tick(T0);
    expect((e as any).backoff.get(KEY) - Date.now()).toBeLessThanOrEqual(3000);
  });
  it("falls back to the backup when the state file is damaged", () => {
    seed(record({}));
    writeFileSync(`${file()}.bak`, readFileSync(file()));
    writeFileSync(file(), '{"nba:2026');
    expect(engine(new ConsensusBook()).snapshot().length).toBe(1);
  });
  it("refuses to start empty when no copy is readable", () => {
    writeFileSync(file(), "{");
    expect(() => engine(new ConsensusBook())).toThrow(/no readable keeper state/);
    expect(existsSync(file())).toBe(true);
  });
});

describe("soccer", () => {
  const key = "epl:20261205:LIV@CHE";
  const over = { key, sport: "epl" as const, home: "CHE", away: "LIV", homeSpread: 0.5, total: 3.5 };
  const put = (p: Partial<GameRecord>) => writeFileSync(file(), JSON.stringify({ [key]: record({ ...over, lastHome: 0, lastAway: 0, lastPeriod: 1, ...p }) }));
  const read = (): GameRecord => JSON.parse(readFileSync(file(), "utf8"))[key];
  const see = (source: "espn" | "cbs", p: Partial<FeedGame>) => feed(source, { ...over, homeScore: 0, awayScore: 0, ...p });
  beforeEach(() => { chain.ixPostUpdate = async () => ({}); chain.pm.fetchMarket = async () => null; });

  it("settles a draw to NO", async () => {
    let side = "";
    chain.pm.fetchMarket = async () => ({ resolved: false });
    chain.pm.send.resolveMarket = async (_: any, s: string) => ((side = s), "sig");
    put({ status: "live", marketEndTs: T0 - 10 });
    const book = new ConsensusBook();
    const f = { status: "final" as const, homeScore: 1, awayScore: 1 };
    book.ingest([see("espn", f), see("cbs", f)]);
    const e = engine(book);
    await e.tick(T0);
    expect(read()).toMatchObject({ status: "final", winner: "draw", lastFairBps: 0 });
    await e.tick(T0 + 1900);
    expect(side).toBe("no");
  });
  it("reprices as the clock runs down without a goal", async () => {
    put({ lastPeriod: 2, lastFairBps: 2500, marketEndTs: T0 + 3000 });
    const book = new ConsensusBook();
    book.ingest([see("espn", { period: 2, clockSecs: 2650 })]);
    const e = engine(book);
    await e.tick(T0);
    expect(calls).toEqual([]);
    book.ingest([see("espn", { period: 2, clockSecs: 900 })]);
    await e.tick(T0);
    expect(calls).toEqual(["send"]);
    expect(read().lastFairBps).toBeLessThan(2200);
  });
  it("opens only when both sources list the match", async () => {
    writeFileSync(file(), "{}");
    const book = new ConsensusBook();
    const pre = { status: "scheduled" as const, period: 0, startTs: T0 + 600 };
    book.ingest([see("espn", pre)]);
    const e = engine(book);
    await e.tick(T0);
    expect(calls).toEqual([]);
    book.ingest([see("cbs", { ...pre, startTs: undefined })]);
    await e.tick(T0);
    expect(calls).toContain("create");
  });
});
