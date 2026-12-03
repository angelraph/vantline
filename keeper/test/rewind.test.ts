import { createPublicKey, verify } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";
import { getClusterConfig } from "@vantline/config";
import { REWIND, parseMemo, type RewindScript } from "@vantline/model";
import { beforeEach, describe, expect, it } from "vitest";
import { Chain } from "../src/chain";
import { RewindKeeper } from "../src/rewind";

const MARKET = PublicKey.unique().toBase58();
const script = (gameId: string): RewindScript => ({ gameId, date: "20261201", home: "HOM", away: "AWY", homeSpread: 0, events: [{ c: 480, h: 90, a: 91 }, { c: 200, h: 93, a: 91 }, { c: 0, h: 95, a: 94 }] });

let dir: string, calls: string[], memos: any[], sigs: any[], chain: any, sol: number, market: any;
const state = () => JSON.parse(readFileSync(join(dir, "rewind-devnet.json"), "utf8"));
const keeper = (maxPerDay = 5) => new RewindKeeper(chain, [script("1"), script("2")], { dataDir: dir, liquidityUsdc: 100, inventoryUsdc: 60, maxPerDay, minSolLamports: 1e8, log: () => {} });
const ask = (blockTime: number, memo = `[21] ${REWIND.requestMemo}`) => ({ signature: `s${blockTime}`, err: null, memo, blockTime });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rewind-"));
  calls = []; memos = []; sigs = []; sol = 1e9;
  market = null;
  chain = {
    cfg: { realMoney: false, usdcMint: PublicKey.unique().toBase58() }, keeper: { publicKey: PublicKey.unique() },
    connection: { getSignaturesForAddress: async () => sigs, getBalance: async () => sol },
    usdcBalance: async () => 1e9, findOwnMarket: async () => null, outcomeBalances: async () => ({ yes: 1, no: 1, usdc: 1e9 }),
    ixMemo: (m: any) => (memos.push(m), {}), send: async () => "sig", recoverSettled: async () => (calls.push("recover"), { errors: [] }),
    pm: {
      yesMint: () => PublicKey.unique(), noMint: () => PublicKey.unique(), fetchMarket: async () => market,
      send: {
        createMarket: async (a: any) => (calls.push("create"), (market = { endTs: Math.floor(Date.now() / 1000) + a.durationSecs, resolved: false }), { marketPda: MARKET }),
        resolveMarket: async (_: any, side: string) => void calls.push(`resolve ${side}`),
      },
    },
  };
});

describe("rewind keeper", () => {
  it("opens one round per fresh request and publishes the hash, not the game", async () => {
    const now = Math.floor(Date.now() / 1000);
    const k = keeper();
    sigs = [ask(now - 500)];
    await k.tick(now);
    expect(calls).toEqual([]);
    sigs = [ask(now + 5)];
    await k.tick(now + 6);
    expect(calls).toEqual(["create"]);
    expect(memos[0]).toMatchObject({ t: "open", rw: 1, h: 90, a: 91 });
    expect(memos[0].k).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(memos)).not.toMatch(/HOM|AWY|20261201/);
  });
  it("refuses past the daily limit or when low on SOL", async () => {
    const now = Math.floor(Date.now() / 1000);
    sigs = [ask(now + 5)];
    await keeper(0).tick(now + 6);
    sol = 1e7;
    await keeper().tick(now + 6);
    expect(calls).toEqual([]);
  });
  it("picks a round up after a restart, settles it and names the game", async () => {
    const now = Math.floor(Date.now() / 1000);
    sigs = [ask(now + 5)];
    await keeper().tick(now + 6);
    market = { ...market };
    sigs = [];
    await keeper().tick(state().round.endTs + 2);
    expect(calls).toEqual(["create", "resolve yes", "recover"]);
    expect(memos.map((m) => m.t)).toEqual(["open", "final", "board"]);
    expect(memos[1]).toMatchObject({ hm: "HOM", aw: "AWY", h: 95, a: 94 });
    expect(state().round).toBeUndefined();
  });
  it("only settles a round it came back too late to announce", async () => {
    const now = Math.floor(Date.now() / 1000);
    writeFileSync(join(dir, "rewind-devnet.json"), JSON.stringify({ nextId: 2, servedTs: now, recent: [], day: "", today: 1, players: {}, round: { id: 1, script: script("1"), salt: "x", market: MARKET, endTs: now - 5, playStart: now - 300, seq: 0, lastH: 90, lastA: 91, lastC: 480, lastFairBps: 5000, lastPostTs: 0, captured: 0 } }));
    market = { resolved: false };
    const k = keeper();
    await k.tick(now);
    await k.tick(now + 1);
    expect(calls).toEqual(["resolve yes", "recover"]);
    expect(memos).toEqual([]);
  });
  it("won't run with real money", () => {
    chain.cfg.realMoney = true;
    expect(() => keeper()).toThrow(/test money/);
    expect(existsSync(join(dir, "rewind-devnet.json"))).toBe(false);
  });
});

it("memos carry a signature by the keeper wallet", () => {
  const kp = Keypair.generate();
  const c = new Chain(getClusterConfig("devnet"), kp, { scoreFeedOnThisCluster: false });
  const m = parseMemo(c.ixMemo({ v: 2, g: "1" }).data.toString("utf8"))!;
  const key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), kp.publicKey.toBuffer()]), format: "der", type: "spki" });
  expect(verify(null, Buffer.from(m.body), key, Buffer.from(m.sig!, "base64"))).toBe(true);
  expect(verify(null, Buffer.from(m.body.replace("1", "2")), key, Buffer.from(m.sig!, "base64"))).toBe(false);
});
