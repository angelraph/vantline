import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { LpShare } from "../src/lpshare";

const keeper = Keypair.generate();
const a = Keypair.generate().publicKey.toBase58();
const b = Keypair.generate().publicKey.toBase58();
const market = Keypair.generate().publicKey;

function fakeChain(positions: { owner: string; shares: number }[], total: number) {
  const sent: any[] = [];
  const chain: any = {
    cfg: { cluster: "devnet", usdcMint: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ").toBase58() },
    keeper,
    pm: {
      program: { account: { lpPosition: { all: async () => positions.map((p) => ({ account: { owner: new PublicKey(p.owner), shares: p.shares } })) } } },
      fetchMarket: async () => ({ totalLpShares: total }),
    },
    ixMemo: (r: unknown) => ({ memo: r }),
    send: async (ixs: any[]) => (sent.push(ixs), `sig${sent.length}`),
  };
  return { chain, sent };
}

describe("LP shield share", () => {
  it("credits outside LPs pro rata and leaves out the keeper", async () => {
    const { chain } = fakeChain([{ owner: keeper.publicKey.toBase58(), shares: 600 }, { owner: a, shares: 300 }, { owner: b, shares: 100 }], 1000);
    const s = new LpShare(chain, mkdtempSync(join(tmpdir(), "lps-")), () => {});
    await s.accrue(market, 2_000_000);
    await s.accrue(market, 1_000_000);
    const owed = s.owedOn(market.toBase58());
    expect(owed[a]).toBeCloseTo(900_000);
    expect(owed[b]).toBeCloseTo(300_000);
    expect(owed[keeper.publicKey.toBase58()]).toBeUndefined();
  });

  it("pays once, in one memo-tagged transaction, and skips dust", async () => {
    const { chain, sent } = fakeChain([{ owner: a, shares: 500 }, { owner: b, shares: 1 }], 1000);
    const dir = mkdtempSync(join(tmpdir(), "lps-"));
    const s = new LpShare(chain, dir, () => {});
    await s.accrue(market, 4_000_000);
    const sigs = await s.pay(market, "T");
    expect(sigs).toEqual(["sig1"]);
    const memo = sent[0].at(-1).memo;
    expect(memo).toMatchObject({ t: "lpshare", m: market.toBase58(), pay: [[a, 2_000_000]] });
    expect(await s.pay(market, "T")).toEqual(["sig1"]);
    expect(sent.length).toBe(1);
    // State survives a restart.
    expect(await new LpShare(chain, dir, () => {}).pay(market, "T")).toEqual(["sig1"]);
  });
});
