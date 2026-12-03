import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";
import { poolMarketSecs, poolName } from "@vantline/model";
import { beforeEach, describe, expect, it } from "vitest";
import { PoolKeeper } from "../src/pools";

const START = 1_800_000_000;
const CLOSE = START - 60;
const DEPOSIT = 35_000_000;
const keeper = Keypair.generate();
const usdc = Keypair.generate().publicKey;
const key = "epl:20270115:FUL@TOT";

let vaults: { publicKey: PublicKey; account: any }[];
let calls: string[];
let final: any;
let status: string;
/** Payment found in the transaction that created every pool. */
let paid: number;
let txOf: (v: string) => string;

function vault(o: Record<string, unknown> = {}) {
  const name = Buffer.alloc(64);
  name.write(poolName({ home: "TOT", away: "FUL", sport: "epl", gameId: "77" }));
  const v = {
    publicKey: Keypair.generate().publicKey,
    account: {
      authority: Keypair.generate().publicKey, resolver: keeper.publicKey, collateralMint: usdc, name: [...name], commitEndTs: CLOSE, marketEndTs: CLOSE + poolMarketSecs("epl"),
      yesTotal: 6e6, noTotal: 4e6, lpBps: 0, allowlistLen: 0, voidGraceSecs: 86_400, launched: false, refunding: false, settled: false, voided: false,
      market: PublicKey.default, ...o,
    },
  };
  vaults.push(v);
  return v;
}

function make(depositLamports = DEPOSIT) {
  const send = {
    launchBetVault: async (v: PublicKey) => (calls.push("launch"), (vaults.find((x) => x.publicKey.equals(v))!.account.launched = true), { signature: "s" }),
    resolveBetVault: async (_: PublicKey, side: string) => (calls.push(`resolve ${side}`), "s"),
    settleBetVault: async () => (calls.push("settle"), "s"),
    voidBetVault: async () => (calls.push("void"), "s"),
  };
  const chain: any = {
    keeper, cfg: { cluster: "devnet", usdcMint: usdc.toBase58() },
    pm: { send, program: { account: { betVault: { all: async () => [...vaults] } } }, fetchMarket: async () => ({ resolved: false, endTs: CLOSE + poolMarketSecs("epl") }) },
    send: async (ixs: any[]) => (calls.push(`return ${Number(ixs[0].data.readBigUInt64LE(4))}`), "s"),
    connection: {
      getSignaturesForAddress: async (v: PublicKey) => [{ signature: txOf(v.toBase58()) }],
      getParsedTransaction: async () => ({
        meta: { err: null },
        transaction: { message: { instructions: vaults.map((v) => ({ program: "system", parsed: { type: "transfer", info: { source: v.account.authority.toBase58(), destination: keeper.publicKey.toBase58(), lamports: paid } } })) } },
      }),
    },
  };
  const book: any = {
    keys: () => [key],
    meta: () => ({ providerId: "77", sport: "epl", startTs: START }),
    get: () => ({ fast: { status }, agreeing: ["espn", "cbs"], final, finalConflict: false }),
  };
  return new PoolKeeper(chain, book, { dataDir: mkdtempSync(join(tmpdir(), "pools-")), depositLamports, challengeSecs: 1800, log: () => {} });
}

beforeEach(() => {
  vaults = [];
  calls = [];
  final = null;
  status = "scheduled";
  paid = DEPOSIT;
  txOf = (v) => v;
});

describe("pool keeper", () => {
  it("launches after stakes close, then settles after the correction window", async () => {
    vault();
    const k = make();
    await k.tick(CLOSE - 30);
    expect(calls).toEqual([]);
    await k.tick(CLOSE + 5);
    expect(calls).toEqual(["launch"]);
    const end = CLOSE + poolMarketSecs("epl");
    final = { homeScore: 1, awayScore: 1 };
    await k.tick(end - 100);
    await k.tick(end + 100);
    expect(calls).toEqual(["launch"]);
    // A corrected result restarts the wait.
    final = { homeScore: 2, awayScore: 1 };
    await k.tick(end + 1600);
    await k.tick(end + 1750);
    expect(calls).toEqual(["launch"]);
    await k.tick(end + 3500);
    expect(calls).toEqual(["launch", "resolve yes", "settle"]);
    await k.tick(end + 3600);
    expect(calls).toHaveLength(3);
  });

  it("settles a draw to the other side", async () => {
    vault();
    const k = make();
    await k.tick(CLOSE + 5);
    final = { homeScore: 0, awayScore: 0 };
    const end = CLOSE + poolMarketSecs("epl");
    await k.tick(end);
    await k.tick(end + 1900);
    expect(calls).toContain("resolve no");
  });

  it("returns the deposit once when only one side staked", async () => {
    vault({ noTotal: 0 });
    const k = make();
    for (const dt of [5, 60, 120]) await k.tick(CLOSE + dt);
    expect(calls).toEqual([`return ${DEPOSIT - 1_000_000}`]);
  });

  it("doesn't launch without the deposit, or count one payment twice", async () => {
    vault();
    paid = 0;
    await make().tick(CLOSE + 5);
    expect(calls).toEqual([]);

    vaults = [];
    paid = DEPOSIT;
    const same = Keypair.generate().publicKey;
    vault({ authority: same });
    vault({ authority: same });
    vaults[1].account.yesTotal = 1e6;
    txOf = () => "shared";
    // Both pools' payments are in one transaction; it lists one transfer.
    const k = make();
    (k as any).chain.connection.getParsedTransaction = async () => ({
      meta: { err: null },
      transaction: { message: { instructions: [{ program: "system", parsed: { type: "transfer", info: { source: same.toBase58(), destination: keeper.publicKey.toBase58(), lamports: DEPOSIT } } }] } },
    });
    await k.tick(CLOSE + 5);
    expect(calls).toEqual(["launch"]);
  });

  it("leaves unfair, late and cancelled pools alone", async () => {
    vault({ lpBps: 5000 });
    await make(0).tick(CLOSE + 5);
    vaults = [];
    vault();
    await make(0).tick(START + 400);
    status = "cancelled";
    await make(0).tick(CLOSE + 5);
    expect(calls).toEqual([]);
  });

  it("launches one pool per game where the keeper pays", async () => {
    vault();
    vault({ yesTotal: 50e6 });
    await make(0).tick(CLOSE + 5);
    expect(calls).toEqual(["launch"]);
    expect(vaults.filter((v) => v.account.launched).map((v) => v.account.yesTotal)).toEqual([50e6]);
  });

  it("calls off a pool whose game never finished", async () => {
    vault();
    const k = make(0);
    await k.tick(CLOSE + 5);
    await k.tick(CLOSE + poolMarketSecs("epl") + 86_400 + 700);
    expect(calls).toEqual(["launch", "void"]);
  });
});
