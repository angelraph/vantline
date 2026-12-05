import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";
import { BN } from "@anchor-lang/core";
import { REWIND, reservesAtPrice, type RewindScript } from "@vantline/model";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The shield itself is tested elsewhere; here it just has to post the score.
vi.mock("../src/shield", () => ({ shieldMove: async () => ({ ixs: [], plan: null, wanted: false, memo: {} }) }));
import { RewindKeeper } from "../src/rewind";
import { SNIPER, planSnipe, sniperKeypair } from "../src/sniper";

const fx = (v: number) => new BN((BigInt(Math.round(v)) * (1n << 48n)).toString());

/** A pm-AMM market account at price `p`, with `left` seconds to run. */
function market(p: number, now: number, left = 200, lEff = 250e6): any {
  const r = reservesAtPrice(p, lEff);
  return {
    endTs: new BN(now + left), lastAccrualTs: new BN(now), lZero: fx(lEff / Math.sqrt(Math.max(left, 1))),
    reserveYes: fx(r.x), reserveNo: fx(r.y), resolved: false, winningSide: 0, authority: PublicKey.unique(),
  };
}

describe("house sniper", () => {
  const now = 1_800_000_000;
  it("buys the side a score made cheap, and only up to its limit", () => {
    const yes = planSnipe(market(0.5, now), 0.7, now)!;
    expect(yes.direction).toBe("usdcToYes");
    expect(yes.edge).toBeGreaterThan(SNIPER.minEdgeUsdc * 1e6);
    expect(yes.amountIn).toBeLessThanOrEqual(SNIPER.maxUsdc * 1e6);
    expect(planSnipe(market(0.6, now), 0.35, now)!.direction).toBe("usdcToNo");
  });
  it("finds nothing in a pool already at the fair price", () => {
    expect(planSnipe(market(0.62, now), 0.62, now)).toBeNull();
    // A small move is eaten by the 2% fee.
    expect(planSnipe(market(0.62, now), 0.625, now)).toBeNull();
  });
  it("takes more from a staler pool", () => {
    const small = planSnipe(market(0.5, now), 0.6, now)!.edge;
    const big = planSnipe(market(0.5, now), 0.8, now)!.edge;
    expect(big).toBeGreaterThan(small);
  });
  it("won't trade a closed market", () => {
    expect(planSnipe({ ...market(0.5, now), resolved: true }, 0.9, now)).toBeNull();
    expect(planSnipe(market(0.5, now, 0), 0.9, now + 1)).toBeNull();
  });
  it("has a fixed address derived from the wallet that runs it", () => {
    const k = Keypair.generate();
    expect(sniperKeypair(k).publicKey.equals(sniperKeypair(k).publicKey)).toBe(true);
    expect(sniperKeypair(k).publicKey.equals(k.publicKey)).toBe(false);
  });
});

const MAIN = PublicKey.unique().toBase58();
const TWIN = PublicKey.unique().toBase58();
const script: RewindScript = { gameId: "1", date: "20261201", home: "HOM", away: "AWY", homeSpread: 0, events: [{ c: 480, h: 90, a: 91 }, { c: 400, h: 93, a: 91 }, { c: 0, h: 95, a: 94 }] };

describe("shield arena in rewind", () => {
  let dir: string, memos: any[], calls: string[], sigs: any[], chain: any, sol: number, snipes: string[];
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "arena-"));
    memos = []; calls = []; sigs = []; sol = 1e9; snipes = [];
    let made = 0;
    const markets: Record<string, any> = {};
    chain = {
      cfg: { realMoney: false, usdcMint: PublicKey.unique().toBase58() }, keeper: Keypair.generate(),
      connection: { getSignaturesForAddress: async () => sigs, getBalance: async () => sol },
      usdcBalance: async () => 1e9, findOwnMarket: async () => null, outcomeBalances: async () => ({ yes: 0, no: 0, usdc: 1e9 }),
      ixMemo: (m: any) => (memos.push(m), {}), ixEnsureOutcomeAtas: async () => [], send: async () => "sig",
      recoverSettled: async (m: PublicKey) => (calls.push(`recover ${m.toBase58() === TWIN ? "twin" : "main"}`), { errors: [] }),
      pm: {
        yesMint: () => PublicKey.unique(), noMint: () => PublicKey.unique(),
        fetchMarket: async (m: PublicKey) => markets[m.toBase58()] ?? null,
        ix: { swap: async () => ({}) },
        send: {
          createMarket: async (a: any) => {
            const pda = made++ ? TWIN : MAIN;
            calls.push(`create ${a.name}`);
            markets[pda] = { endTs: { toNumber: () => 0 }, resolved: false };
            markets[pda].endTs = Math.floor(Date.now() / 1000) + a.durationSecs;
            return { marketPda: pda };
          },
          resolveMarket: async (m: PublicKey, side: string) => void calls.push(`resolve ${m.toBase58() === TWIN ? "twin" : "main"} ${side}`),
        },
      },
    };
  });
  const keeper = () => {
    const k = new RewindKeeper(chain, [script], { dataDir: dir, liquidityUsdc: 100, inventoryUsdc: 60, maxPerDay: 5, minSolLamports: 1e8, twin: true, sniperDelaySecs: 4, log: () => {} });
    (k as any).sniper = {
      address: "Sniper1111111111111111111111111111111111111",
      fund: async () => void calls.push("fund"),
      snipe: async (m: PublicKey, fair: number, _now: number, memo: (r: any) => any) => {
        const pool = m.toBase58() === TWIN ? "open" : "shield";
        snipes.push(`${pool} ${fair}`);
        // The open pool is stale after a score; the shielded one is already at the fair price.
        const r = pool === "open" ? { sig: "s", edge: 1_500_000, amountIn: 10_000_000, direction: "usdcToYes" } : { edge: 0, amountIn: 0 };
        if (r.sig) memo(r);
        return r;
      },
      claim: async (m: PublicKey) => (calls.push(`claim ${m.toBase58() === TWIN ? "twin" : "main"}`), null),
    };
    return k;
  };
  const state = () => JSON.parse(readFileSync(join(dir, "rewind-devnet.json"), "utf8"));

  it("opens a twin pool beside the round and names it in the open record", async () => {
    const now = Math.floor(Date.now() / 1000);
    sigs = [{ signature: "a", err: null, memo: REWIND.requestMemo, blockTime: now + 1 }];
    await keeper().tick(now + 2);
    expect(calls).toEqual(["create Vantline Rewind 1", "create Vantline Rewind 1 open", "fund"]);
    expect(memos[0]).toMatchObject({ t: "open", tw: TWIN });
  });
  it("skips the twin when SOL is short, and the round still runs", async () => {
    const now = Math.floor(Date.now() / 1000);
    sol = 1.2e8;
    sigs = [{ signature: "a", err: null, memo: REWIND.requestMemo, blockTime: now + 1 }];
    await keeper().tick(now + 2);
    expect(calls).toEqual(["create Vantline Rewind 1"]);
    expect(memos[0].tw).toBeUndefined();
    expect(state().round.twin).toBe("");
  });
  it("snipes both pools only after the delay, never touching the shield", async () => {
    const now = Math.floor(Date.now() / 1000);
    sigs = [{ signature: "a", err: null, memo: REWIND.requestMemo, blockTime: now + 1 }];
    const k = keeper();
    await k.tick(now + 2);
    const r = state().round;
    // Just after the first basket (clock 400) the score posts and the sniper is queued.
    const t = r.playStart + ((480 - 399) / 480) * REWIND.playSecs;
    await k.tick(t);
    expect(memos.at(-1)).toMatchObject({ t: "score", h: 93, a: 91 });
    expect(snipes).toEqual([]);
    await k.tick(t + 3);
    expect(snipes).toEqual([]);
    await k.tick(t + 4.5);
    expect(snipes.map((s) => s.split(" ")[0])).toEqual(["open", "shield"]);
    expect(memos.filter((m) => m.t === "snipe")).toEqual([expect.objectContaining({ pool: "open", e: 1_500_000 })]);
    expect(state().round).toMatchObject({ takenOpen: 1_500_000, looks: 1 });
    expect(state().round.takenShield ?? 0).toBe(0);
  });
  it("settles both pools and reports what each gave away", async () => {
    const now = Math.floor(Date.now() / 1000);
    sigs = [{ signature: "a", err: null, memo: REWIND.requestMemo, blockTime: now + 1 }];
    const k = keeper();
    await k.tick(now + 2);
    const st = state();
    Object.assign(st.round, { takenOpen: 2_000_000, takenShield: 0, looks: 7 });
    require("node:fs").writeFileSync(join(dir, "rewind-devnet.json"), JSON.stringify(st));
    sigs = [];
    await keeper().tick(st.round.endTs + 2);
    expect(calls).toEqual(expect.arrayContaining(["resolve main yes", "resolve twin yes", "recover main", "recover twin", "claim main", "claim twin"]));
    expect(memos.find((m) => m.t === "final")).toMatchObject({ tw: TWIN, to: 2_000_000, ts: 0, lk: 7 });
  });
});
