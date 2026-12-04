"use client";
import { useCallback, useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError, type LpPositionAccount, type MarketAccount } from "@pm-amm/sdk";
import { i80f48ToNumber, phi, phiInv } from "@pm-amm/sdk/math";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { parseMemo } from "@vantline/model";
import { useTrader } from "@/lib/trading";
import { useCluster } from "@/lib/cluster";
import { marketState } from "@/lib/pm-amm-helpers";
import type { GameView } from "@/lib/types";
import { usd } from "@/lib/format";

const MIN_DEPOSIT = 1;

/** Add liquidity to a game's pool, see your share, take it back, and collect after settlement. */
export function LiquidityPanel({ g, onDone }: { g: GameView; onDone: () => void }) {
  const t = useTrader();
  const { cfg } = useCluster();
  const { setVisible } = useWalletModal();
  const [open, setOpen] = useState(false);
  const [amountStr, setAmountStr] = useState("");
  const [m, setM] = useState<MarketAccount | null>(null);
  const [lp, setLp] = useState<LpPositionAccount | null>(null);
  const [paid, setPaid] = useState<{ amt: number; sig: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);
  const address = g.market?.address;

  const load = useCallback(async () => {
    if (!address) return;
    const market = new PublicKey(address);
    const [acct, pos] = await Promise.all([t.readClient.fetchMarket(market), t.publicKey ? t.readClient.fetchLpPosition(market, t.publicKey) : null]);
    setM(acct);
    setLp(pos && Number(pos.shares) > 0 ? pos : null);
  }, [address, t.readClient, t.publicKey]);
  useEffect(() => {
    load().catch(() => {});
    const id = setInterval(() => load().catch(() => {}), 10_000);
    return () => clearInterval(id);
  }, [load]);

  // The keeper's shield-share payout for this market, if one reached this wallet.
  useEffect(() => {
    if (!address || !t.publicKey || !g.market?.resolved || cfg.realMoney) return;
    const ata = getAssociatedTokenAddressSync(new PublicKey(cfg.usdcMint), t.publicKey);
    t.connection.getSignaturesForAddress(ata, { limit: 100 }).then((sigs) => {
      for (const s of sigs) {
        const p = parseMemo(s.memo);
        if (!p || p.record.t !== "lpshare" || p.record.m !== address) continue;
        const row = (p.record.pay as [string, number][] | undefined)?.find(([o]) => o === t.publicKey!.toBase58());
        if (row) return setPaid({ amt: row[1] / 1e6, sig: s.signature });
      }
    }, () => {});
  }, [address, t.publicKey, t.connection, g.market?.resolved, cfg.usdcMint, cfg.realMoney]);

  if (!address || !m) return null;
  const st = marketState(m);
  const tradable = !st.resolved && !st.expired && g.status !== "final" && g.status !== "cancelled";
  if (!tradable && !lp) return null;

  const total = Number(m.totalLpShares);
  const shares = lp ? Number(lp.shares) : 0;
  const share = total > 0 ? shares / total : 0;
  const p = Math.min(0.999, Math.max(0.001, st.price));
  const poolValue = st.lEff * phi(phiInv(p)) / 1e6;
  // What withdrawing would hand back, valued at today's price: a slice of the pool's reserves, the
  // entry surplus the program keeps for this position, and the team shares paid out but not yet claimed.
  const mine = lp ? (() => {
    const sh = i80f48ToNumber(lp.shares);
    const yes = share * st.x + Number(lp.excessYes) + Math.max(0, i80f48ToNumber(m.cumYesPerShare) - i80f48ToNumber(lp.yesPerShareCheckpoint)) * sh;
    const no = share * st.y + Number(lp.excessNo) + Math.max(0, i80f48ToNumber(m.cumNoPerShare) - i80f48ToNumber(lp.noPerShareCheckpoint)) * sh;
    return (yes * p + no * (1 - p)) / 1e6;
  })() : 0;
  const amount = Number(amountStr) || 0;
  const balance = t.balances?.usdc ?? 0;
  const market = new PublicKey(address);

  async function run(label: string, f: () => Promise<string>) {
    if (!t.client) return setVisible(true);
    setBusy(label);
    setMsg(null);
    try {
      const sig = await f();
      setMsg({ ok: true, text: label, sig });
      setAmountStr("");
      await Promise.all([load(), t.refresh()]).catch(() => {});
      onDone();
    } catch (e: any) {
      const mapped = mapAnchorError(e);
      setMsg({ ok: false, text: mapped ? mapped.msg || mapped.name : (e?.message ?? String(e)).split("\n")[0].slice(0, 160) });
    } finally {
      setBusy(null);
    }
  }

  const deposit = () => run(`Added ${usd(amount)} of liquidity`, () => t.client!.send.depositLiquidity(market, amount));
  // Withdrawing returns YES and NO shares. Matching pairs are turned back into USDC straight away;
  // whatever is left over is one team's shares, which stay in the wallet to cash out or claim.
  const withdraw = () => run("Liquidity withdrawn", async () => {
    const c = t.client!;
    const sig = await c.send.withdrawLiquidity(market, lp!.shares);
    const me = t.publicKey!;
    const { value: [y, n] } = await t.connection.getMultipleParsedAccounts([getAssociatedTokenAddressSync(c.yesMint(market), me), getAssociatedTokenAddressSync(c.noMint(market), me)]);
    const amt = (a: typeof y) => Number((a?.data as any)?.parsed?.info?.tokenAmount?.amount ?? 0);
    const pairs = Math.min(amt(y), amt(n));
    return pairs > 0 ? c.send.redeemPair(market, pairs) : sig;
  });
  const collect = () => run("Liquidity collected", async () => {
    const c = t.client!;
    let sig = "";
    try { sig = await c.send.claimLpResiduals(market); } catch (e: any) { if (!/NoResiduals/i.test(String(e?.message) + (e?.logs ?? []).join(" "))) throw e; }
    try { sig = await c.send.claimWinnings(market); } catch (e) { if (!sig) throw e; }
    return sig;
  });

  return (
    <div className="card overflow-hidden">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-5 py-4 text-left">
        <span>
          <span className="block text-[14px] font-bold">Provide liquidity</span>
          <span className="block text-[12px] text-muted">{lp ? `You own ${(share * 100).toFixed(share < 0.01 ? 2 : 1)}% of this pool` : `Pool ${usd(poolValue)} · earn a share of the shield`}</span>
        </span>
        <span className={`text-[20px] text-muted transition ${open ? "rotate-45" : ""}`}>+</span>
      </button>

      {open && (
        <div className="border-t border-line p-5">
          {lp && (
            <div className="mb-4 space-y-1.5 rounded-xl bg-panel-2 p-3.5 text-[13px]">
              <div className="flex justify-between"><span className="text-muted">Deposited</span><span className="tabular font-semibold">{usd(Number(lp.collateralDeposited) / 1e6)}</span></div>
              <div className="flex justify-between"><span className="text-muted">Share of the pool</span><span className="tabular font-semibold">{(share * 100).toFixed(2)}%</span></div>
              {!st.resolved && <div className="flex justify-between"><span className="text-muted">Worth now</span><span className="tabular font-semibold">{usd(mine)}</span></div>}
              {paid && (
                <div className="flex justify-between"><span className="text-muted">Shield share paid</span><a className="tabular font-semibold text-up underline" href={cfg.explorerTx(paid.sig)} target="_blank" rel="noreferrer">{usd(paid.amt)}</a></div>
              )}
            </div>
          )}

          {tradable ? (
            <>
              <div className="flex items-center rounded-xl border border-line bg-panel-2 px-4 focus-within:border-brand/60">
                <span className="text-[18px] font-bold text-dim">$</span>
                <input inputMode="decimal" value={amountStr} onChange={(e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && setAmountStr(e.target.value)} placeholder="0" aria-label="Liquidity in USDC" className="tabular h-12 w-full bg-transparent pl-1 text-right text-[20px] font-bold outline-none placeholder:text-dim" />
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {[10, 25, 100].map((v) => (
                  <button key={v} onClick={() => setAmountStr(String(v))} className="h-9 rounded-lg bg-panel-2 text-[12px] font-bold text-muted hover:text-text">{usd(v, 0)}</button>
                ))}
                <button onClick={() => setAmountStr(String(Math.floor(balance)))} className="h-9 rounded-lg bg-panel-2 text-[12px] font-bold text-muted hover:text-text">Max</button>
              </div>
              <button
                disabled={!!busy || (t.kind !== "none" && (t.status !== "ready" || amount < MIN_DEPOSIT || amount > balance))}
                onClick={deposit}
                className="mt-3 h-12 w-full rounded-xl bg-brand-grad font-bold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                {busy ?? (t.kind === "none" ? "Connect wallet" : t.status !== "ready" ? "Preparing wallet…" : amount < MIN_DEPOSIT ? `Enter ${usd(MIN_DEPOSIT, 0)} or more` : amount > balance ? "Not enough USDC" : `Add ${usd(amount)} of liquidity`)}
              </button>
              {lp && (
                <button disabled={!!busy} onClick={withdraw} className="mt-2 h-11 w-full rounded-xl border border-line-2 text-[14px] font-bold disabled:opacity-50">
                  {busy ?? "Withdraw my liquidity"}
                </button>
              )}
              <p className="mt-3 text-[12px] leading-relaxed text-muted">
                Your USDC joins the pool that traders buy from. As the game runs, the pool pays its providers in team shares, and at the end it holds mostly the losing side, so you can lose money.
                {cfg.realMoney ? "" : " On devnet, each time the score shield moves the price you are credited with your share of what it captured, paid in USDC when the market settles."}
              </p>
            </>
          ) : st.resolved ? (
            <button disabled={!!busy} onClick={collect} className="h-11 w-full rounded-xl bg-up font-bold text-black disabled:opacity-60">{busy ?? "Collect my liquidity"}</button>
          ) : (
            <p className="text-[13px] text-muted">Trading has closed. You can collect your liquidity once the market settles.</p>
          )}

          {msg && (
            <div className={`toast-in mt-3 rounded-lg px-3 py-2.5 text-[12px] font-semibold ${msg.ok ? "bg-up/10 text-up" : "bg-down/10 text-down"}`}>
              {msg.ok ? "✓ " : ""}{msg.text}
              {msg.sig && <a className="ml-2 underline" href={cfg.explorerTx(msg.sig)} target="_blank" rel="noreferrer">View transaction</a>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
