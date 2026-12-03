import type { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { planRebalanceFromPrice, type RebalancePlan } from "@vantline/model";
import type { Chain } from "./chain";
import { marketState, minOutput, quoteSwap } from "./pm-amm-helpers";

export interface ShieldMove {
  ixs: TransactionInstruction[];
  /** The swap being made, or null if there is none to make. */
  plan: RebalancePlan | null;
  /** The pool is off fair value, whether or not the inventory allows a swap. */
  wanted: boolean;
  /** Auditable record for the same transaction: anyone can recompute the value captured. */
  memo: Record<string, unknown>;
}

/** The fee-free YES/NO swap from keeper inventory that moves a pool to fair value. */
export async function shieldMove(chain: Chain, market: PublicKey, fair: number, now: number): Promise<ShieldMove> {
  const none: ShieldMove = { ixs: [], plan: null, wanted: false, memo: {} };
  const m = await chain.pm.fetchMarket(market);
  if (!m || m.resolved) return none;
  const s = marketState(m, now);
  if (s.expired) return none;
  const bal = await chain.outcomeBalances(market);
  const ideal = planRebalanceFromPrice(s.price, s.lEff, fair, { minMove: 0.004 });
  if (ideal.direction === "none") return none;
  const maxIn = (ideal.direction === "noToYes" ? bal.no : bal.yes) * 0.98;
  const plan = planRebalanceFromPrice(s.price, s.lEff, fair, { minMove: 0.004, maxIn });
  if (plan.direction === "none" || plan.amountIn < 10_000) return { ...none, wanted: true };
  const amountIn = Math.floor(plan.amountIn);
  const q = quoteSwap(m, plan.direction, amountIn);
  return {
    plan,
    wanted: true,
    ixs: [
      ...(await chain.ixEnsureOutcomeAtas(market)),
      await chain.pm.ix.swap({ signer: chain.keeper.publicKey, market, direction: plan.direction, amountIn, minOutput: minOutput(q, 150), creatorAuthority: m.authority }),
    ],
    memo: { shield: 1, dir: plan.direction, in: amountIn, pb: Math.round(plan.priceBefore * 1e4), pa: Math.round(plan.priceAfter * 1e4), fair: Math.round(fair * 1e4), cap: Math.round(plan.capturedValue) },
  };
}
