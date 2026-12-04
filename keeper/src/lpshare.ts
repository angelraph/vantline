import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { Chain } from "./chain";

/** Smallest payout worth a transaction, USDC raw units. Smaller amounts stay owed and are dropped. */
const MIN_PAY = 10_000;
/** Payouts per transaction. Each needs an account-creation and a transfer instruction. */
const PER_TX = 4;
/** Byte offset of `market` in an LpPosition account: 8 discriminator + 32 owner. */
const MARKET_OFFSET = 40;

interface State {
  /** market -> owner -> USDC owed, raw units (fractional while it accrues). */
  owed: Record<string, Record<string, number>>;
  /** market -> payout signatures, once paid. */
  paid: Record<string, string[]>;
}

/**
 * Outside liquidity providers' share of what the score shield captures.
 *
 * The shield's swaps come from the keeper's own inventory, so its gains land in the keeper wallet.
 * Every time it captures value on a market, each outside LP is credited with its share of that
 * capture, in proportion to its LP shares at that moment. When the market settles, the keeper pays
 * the total in USDC with a memo anyone can check. Joining late only earns from later captures.
 */
export class LpShare {
  private st: State = { owed: {}, paid: {} };
  private file: string;
  private cache = new Map<string, { at: number; list: { owner: string; shares: number }[] }>();

  constructor(private chain: Chain, dataDir: string, private log: (m: string, extra?: Record<string, unknown>) => void) {
    this.file = join(dataDir, `lpshare-${chain.cfg.cluster}.json`);
    if (existsSync(this.file)) this.st = JSON.parse(readFileSync(this.file, "utf8"));
  }

  private save() {
    writeFileSync(this.file + ".tmp", JSON.stringify(this.st, null, 1));
    renameSync(this.file + ".tmp", this.file);
  }

  /** LP positions on a market other than the keeper's own, refreshed at most once a minute. */
  async outsiders(market: PublicKey): Promise<{ owner: string; shares: number }[]> {
    const key = market.toBase58();
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return hit.list;
    const rows = await (this.chain.pm.program.account as any).lpPosition.all([{ memcmp: { offset: MARKET_OFFSET, bytes: key } }]);
    const me = this.chain.keeper.publicKey.toBase58();
    const list = rows
      .map((r: any) => ({ owner: r.account.owner.toBase58(), shares: Number(r.account.shares) }))
      .filter((p: { owner: string; shares: number }) => p.owner !== me && p.shares > 0);
    this.cache.set(key, { at: Date.now(), list });
    return list;
  }

  /** Credit outside LPs with their share of one shield capture (raw USDC). */
  async accrue(market: PublicKey, captured: number) {
    if (!(captured > 0)) return;
    const list = await this.outsiders(market);
    if (!list.length) return;
    const m = await this.chain.pm.fetchMarket(market);
    const total = m ? Number(m.totalLpShares) : 0;
    if (!(total > 0)) return;
    const owed = (this.st.owed[market.toBase58()] ??= {});
    for (const p of list) owed[p.owner] = (owed[p.owner] ?? 0) + (captured * p.shares) / total;
    this.save();
  }

  owedOn(market: string): Record<string, number> {
    return this.st.owed[market] ?? {};
  }

  /** Pay what each outside LP is owed on a settled market. Safe to call more than once. */
  async pay(market: PublicKey, label: string): Promise<string[]> {
    const key = market.toBase58();
    if (this.st.paid[key]) return this.st.paid[key];
    const due = Object.entries(this.st.owed[key] ?? {}).map(([o, v]) => [o, Math.floor(v)] as const).filter(([, v]) => v >= MIN_PAY);
    const sigs: string[] = [];
    const chain = this.chain;
    const mint = new PublicKey(chain.cfg.usdcMint);
    const from = getAssociatedTokenAddressSync(mint, chain.keeper.publicKey);
    for (let i = 0; i < due.length; i += PER_TX) {
      const batch = due.slice(i, i + PER_TX);
      const ixs: TransactionInstruction[] = [];
      for (const [owner, amt] of batch) {
        const o = new PublicKey(owner);
        const to = getAssociatedTokenAddressSync(mint, o);
        ixs.push(createAssociatedTokenAccountIdempotentInstruction(chain.keeper.publicKey, to, o, mint), createTransferInstruction(from, to, chain.keeper.publicKey, amt));
      }
      ixs.push(chain.ixMemo({ v: 4, t: "lpshare", m: key, pay: batch.map(([o, a]) => [o, a]) }));
      sigs.push(await chain.send(ixs, [], 300_000));
      this.log(`lp shield share ${label}`, { sig: sigs.at(-1), paid: batch.length });
    }
    this.st.paid[key] = sigs;
    this.save();
    return sigs;
  }
}
