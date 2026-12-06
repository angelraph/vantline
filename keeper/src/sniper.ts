import { createHash } from "node:crypto";
import { Keypair, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { MarketAccount, SwapDirection } from "@pm-amm/sdk";
import type { Chain } from "./chain";
import { marketState, minOutput, quoteSwap } from "./pm-amm-helpers";

/**
 * The house sniper: a wallet that does what a fast trader does after every score. It buys the side
 * the score made cheap, if the pool still shows the old price. Run against a shielded pool and an
 * unshielded twin of the same game, its takings measure what the shield saves, on chain.
 *
 * Its key comes from the wallet that runs it, so it needs no secret of its own. The keeper pays its
 * fees; the sniper only holds test USDC and the shares it buys.
 */
export const SNIPER = {
  /** Most it spends on one score. */
  maxUsdc: 25,
  /** A trade must be worth at least this much at fair value, after the 2% fee. */
  minEdgeUsdc: 0.05,
  /** Kept topped up to this. */
  floatUsdc: 60,
} as const;

/** Compute budget for a snipe: two idempotent ATA creates, a swap (~540k) and a signed memo (~30k). */
export const SNIPE_CU = 1_000_000;

export function sniperKeypair(owner: Keypair): Keypair {
  return Keypair.fromSeed(createHash("sha256").update(owner.secretKey.subarray(0, 32)).update("vantline-house-sniper").digest());
}

export interface SnipePlan {
  direction: SwapDirection;
  /** USDC in, raw units. */
  amountIn: number;
  /** Shares out, raw units. */
  out: number;
  /** Value of the shares at the fair price minus the USDC paid, raw units. */
  edge: number;
}

/**
 * The best buy against `fairYes` at `now`: the side the pool underprices, sized to take the most value
 * at fair price after the fee. Null if nothing is worth taking.
 */
export function planSnipe(m: MarketAccount, fairYes: number, now: number, maxUsdc: number = SNIPER.maxUsdc, minEdgeUsdc: number = SNIPER.minEdgeUsdc): SnipePlan | null {
  const s = marketState(m, now);
  if (s.resolved || s.expired) return null;
  const direction: SwapDirection = fairYes > s.price ? "usdcToYes" : "usdcToNo";
  const worth = direction === "usdcToYes" ? fairYes : 1 - fairYes;
  let best: SnipePlan | null = null;
  const steps = 48;
  for (let i = 1; i <= steps; i++) {
    const amountIn = Math.round((maxUsdc * 1e6 * i) / steps);
    let out: number;
    try {
      out = quoteSwap(m, direction, amountIn, now).out;
    } catch {
      return null;
    }
    const edge = out * worth - amountIn;
    if (!best || edge > best.edge) best = { direction, amountIn, out, edge };
  }
  return best && best.edge >= minEdgeUsdc * 1e6 ? best : null;
}

export interface SnipeResult {
  sig?: string;
  /** Raw USDC units; 0 when there was nothing worth taking. */
  edge: number;
  amountIn: number;
  direction?: SwapDirection;
}

export class HouseSniper {
  readonly key: Keypair;

  constructor(private chain: Chain) {
    this.key = sniperKeypair(chain.keeper);
  }

  get address(): string {
    return this.key.publicKey.toBase58();
  }

  private ata(mint: PublicKey) {
    return getAssociatedTokenAddressSync(mint, this.key.publicKey);
  }

  /** Test USDC the sniper holds, raw units. */
  async usdc(): Promise<number> {
    const info = await this.chain.connection.getParsedAccountInfo(this.ata(new PublicKey(this.chain.cfg.usdcMint)));
    return Number((info.value?.data as any)?.parsed?.info?.tokenAmount?.amount ?? 0);
  }

  /** Tops the sniper up from the keeper's test USDC so it can always take a full snipe on both pools. */
  async fund(): Promise<void> {
    const have = await this.usdc();
    const need = SNIPER.floatUsdc * 1e6 - have;
    if (need < SNIPER.maxUsdc * 1e6) return;
    const mint = new PublicKey(this.chain.cfg.usdcMint);
    const k = this.chain.keeper.publicKey;
    await this.chain.send([
      createAssociatedTokenAccountIdempotentInstruction(k, this.ata(mint), this.key.publicKey, mint),
      createTransferInstruction(getAssociatedTokenAddressSync(mint, k), this.ata(mint), k, Math.round(need)),
    ], [], 200_000);
  }

  private atas(market: PublicKey): TransactionInstruction[] {
    const k = this.chain.keeper.publicKey;
    return [this.chain.pm.yesMint(market), this.chain.pm.noMint(market)].map((mint) =>
      createAssociatedTokenAccountIdempotentInstruction(k, this.ata(mint), this.key.publicKey, mint));
  }

  /** Measure, and take if worth it, what the pool offers against `fairYes`. `memo` is recorded in the same transaction. */
  async snipe(market: PublicKey, fairYes: number, now: number, memo: (r: SnipeResult) => TransactionInstruction): Promise<SnipeResult> {
    const m = await this.chain.pm.fetchMarket(market);
    if (!m) return { edge: 0, amountIn: 0 };
    const plan = planSnipe(m, fairYes, now);
    if (!plan) return { edge: 0, amountIn: 0 };
    const res: SnipeResult = { edge: Math.round(plan.edge), amountIn: plan.amountIn, direction: plan.direction };
    const swap = await this.chain.pm.ix.swap({
      signer: this.key.publicKey, market, direction: plan.direction, amountIn: plan.amountIn,
      minOutput: minOutput(quoteSwap(m, plan.direction, plan.amountIn, now), 300), creatorAuthority: m.authority,
    });
    // A pm-AMM swap alone uses about 540k compute units; the signed memo after it needs room too.
    res.sig = await this.chain.send([...this.atas(market), swap, memo(res)], [this.key], SNIPE_CU);
    return res;
  }

  /** After a round: turn winning shares back into test USDC. */
  async claim(market: PublicKey): Promise<string | null> {
    const infos = await this.chain.connection.getMultipleParsedAccounts([this.chain.pm.yesMint(market), this.chain.pm.noMint(market)].map((x) => this.ata(x)));
    const held = infos.value.reduce((n, i) => n + Number((i?.data as any)?.parsed?.info?.tokenAmount?.amount ?? 0), 0);
    if (!held) return null;
    const ix = await this.chain.pm.ix.claimWinnings({ signer: this.key.publicKey, market });
    return this.chain.send([ix], [this.key], 800_000);
  }
}
