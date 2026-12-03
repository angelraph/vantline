"use client";
import { useCallback, useEffect, useState } from "react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { mapAnchorError, randomU48 } from "@pm-amm/sdk";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { POOL, poolMarketSecs, poolName, poolPayout } from "@vantline/model";
import { useTrader } from "@/lib/trading";
import { useCluster } from "@/lib/cluster";
import type { GameView, PoolView } from "@/lib/types";
import { usd } from "@/lib/format";
import { sideLabel } from "./ui";

type Side = "home" | "away";
/** Rent a new pool and a first stake lock up in the user's wallet (measured on devnet), plus fees. */
const CREATE_RENT_SOL = 0.004;

/** A pot for one game: the two sides stake before the start and the winners split everything. */
export function PoolPanel({ g, onDone }: { g: GameView; onDone: () => void }) {
  const t = useTrader();
  const { cfg } = useCluster();
  const { setVisible } = useWalletModal();
  const [side, setSide] = useState<Side>("home");
  const [amountStr, setAmountStr] = useState("");
  const [stakes, setStakes] = useState<Record<string, { home: number; away: number }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);
  const pools = g.pools ?? [];
  const now = Date.now() / 1000;
  const amount = Number(amountStr) || 0;
  const key = pools.map((p) => p.address).join(",");

  const load = useCallback(async () => {
    if (!t.publicKey || !key) return setStakes({});
    const list = key.split(",").map((a) => new PublicKey(a));
    const accts = await (t.readClient.program.account as any).betPosition.fetchMultiple(list.map((v) => t.readClient.betPosition(v, t.publicKey!)));
    setStakes(Object.fromEntries(accts.flatMap((a: any, i: number) => (a ? [[list[i].toBase58(), { home: Number(a.yesAmount) / 1e6, away: Number(a.noAmount) / 1e6 }]] : []))));
  }, [t.publicKey, t.readClient, key]);
  useEffect(() => {
    load().catch(() => {});
    const id = setInterval(() => load().catch(() => {}), 10_000);
    return () => clearInterval(id);
  }, [load]);

  const open = g.status === "scheduled" ? pools.find((p) => !p.launched && !p.refunding && p.commitEndTs > now) : undefined;
  const commitSecs = Math.floor(g.startTs - POOL.closeBeforeStartSecs - now);
  const canCreate = g.status === "scheduled" && !open && commitSecs >= POOL.minCommitSecs && commitSecs <= POOL.maxCommitSecs;
  const mine = pools.filter((p) => p !== open && stakes[p.address]);
  if (!cfg.pools || (!open && !canCreate && mine.length === 0)) return null;

  const deposit = cfg.poolDepositLamports / 1e9;
  const solNeeded = canCreate ? CREATE_RENT_SOL + deposit : 0.001;
  const balance = t.balances?.usdc ?? 0;
  const lowSol = t.kind !== "none" && (t.balances?.sol ?? 0) < solNeeded;

  async function run(label: string, f: () => Promise<string>) {
    if (!t.client) return setVisible(true);
    setBusy(label);
    setMsg(null);
    try {
      const sig = await f();
      setMsg({ ok: true, text: label, sig });
      await Promise.all([load(), t.refresh()]).catch(() => {});
      onDone();
    } catch (e: any) {
      const mapped = mapAnchorError(e);
      setMsg({ ok: false, text: mapped ? mapped.msg || mapped.name : (e?.message ?? String(e)).slice(0, 160) });
    } finally {
      setBusy(null);
    }
  }

  const stake = () =>
    run(`${usd(amount)} staked on ${sideLabel(g, side)}`, async () => {
      const c = t.client!;
      const pmSide = side === "home" ? "yes" : "no";
      if (open) return c.send.betCommit(new PublicKey(open.address), pmSide, amount);
      // Opening a pool and placing its first stake is one transaction, so there is never an empty pool to pay for.
      const me = t.publicKey!;
      const mint = new PublicKey(cfg.usdcMint);
      const vaultId = randomU48();
      const keeper = new PublicKey(cfg.keeper);
      const ixs = [
        await c.ix.initializeBetVault({
          authority: me, vaultId, name: poolName(g),
          commitDurationSecs: Math.floor(g.startTs - POOL.closeBeforeStartSecs - Date.now() / 1000),
          marketDurationSecs: poolMarketSecs(g.sport), minTotal: POOL.minTotalUsdc * 1e6, lpBps: POOL.lpBps,
          resolver: keeper, voidGraceSecs: POOL.voidGraceSecs, collateralMint: mint,
        }),
        createAssociatedTokenAccountIdempotentInstruction(me, getAssociatedTokenAddressSync(mint, me), me, mint),
        await c.ix.betCommit({ signer: me, betVault: c.betVaultPda(vaultId), side: pmSide, amount: Math.round(amount * 1e6), collateralMint: mint }),
      ];
      if (cfg.poolDepositLamports > 0) ixs.push(SystemProgram.transfer({ fromPubkey: me, toPubkey: keeper, lamports: cfg.poolDepositLamports }));
      return c.sendIxs(ixs);
    });

  const home = open?.homeUsdc ?? 0;
  const away = open?.awayUsdc ?? 0;
  const pay = amount > 0 ? poolPayout(amount, side === "home" ? home : away, side === "home" ? away : home) : 0;
  const lonely = (side === "home" ? away : home) === 0;

  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <div className="flex items-center justify-between">
          <span className="text-[14px] font-bold">Player pool</span>
          <span className="tabular text-[13px] font-bold">{usd(home + away)} <span className="font-semibold text-muted">in the pot</span></span>
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-muted">
          Players fund both sides. Stakes close a minute before the start and the winners split the whole pot. If one side has no stakes, or under 1% of the pot, everyone is refunded.
        </p>
      </div>

      {(open || canCreate) && (
        <div className="p-5">
          <div className="grid grid-cols-2 gap-2">
            {(["away", "home"] as const).map((s) => {
              const c = s === "home" ? g.homeColor : g.awayColor;
              return (
                <button key={s} onClick={() => setSide(s)} className="rounded-xl border-2 px-3 py-2.5 text-left transition" style={{ borderColor: side === s ? c : "var(--line)", background: side === s ? `${c}2a` : "var(--panel-2)" }}>
                  <div className="truncate text-[12px] font-semibold text-muted">{sideLabel(g, s)}</div>
                  <div className="tabular text-[17px] font-extrabold">{usd(s === "home" ? home : away)}</div>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex items-center rounded-xl border border-line bg-panel-2 px-4 focus-within:border-brand/60">
            <span className="text-[18px] font-bold text-dim">$</span>
            <input inputMode="decimal" value={amountStr} onChange={(e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && setAmountStr(e.target.value)} placeholder="0" aria-label="Stake in USDC" className="tabular h-12 w-full bg-transparent pl-1 text-right text-[20px] font-bold outline-none placeholder:text-dim" />
          </div>
          <div className="mt-3 space-y-1.5 rounded-xl bg-panel-2 p-3.5 text-[13px]">
            <div className="flex justify-between"><span className="text-muted">{sideLabel(g, side)} pays</span><span className="tabular font-bold text-up">{amount > 0 ? (lonely ? "Waiting for the other side" : usd(pay)) : "—"}</span></div>
            {open && stakes[open.address] && (
              <div className="flex justify-between"><span className="text-muted">Your stake</span><span className="tabular font-semibold">{usd(stakes[open.address].home + stakes[open.address].away)}</span></div>
            )}
            {canCreate && deposit > 0 && (
              <div className="flex justify-between"><span className="text-muted">Launch deposit</span><span className="tabular font-semibold">{deposit} SOL</span></div>
            )}
          </div>
          {canCreate && (
            <p className="mt-2.5 text-[12px] leading-relaxed text-muted">
              You&apos;d be opening this pool, which locks about {CREATE_RENT_SOL} SOL in account rent.
              {deposit > 0 && " The launch deposit pays Solana's rent for the market when the game starts. It comes back, less 0.001 SOL, if the pool doesn't launch."}
            </p>
          )}
          <button
            disabled={!!busy || (t.kind !== "none" && (t.status !== "ready" || amount < POOL.minStakeUsdc || amount > balance || lowSol))}
            onClick={stake}
            className="mt-4 h-12 w-full rounded-xl bg-brand-grad font-bold text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {busy ?? (t.kind === "none" ? "Connect wallet" : t.status !== "ready" ? "Preparing wallet…" : lowSol ? `Needs ${solNeeded.toFixed(3)} SOL` : amount < POOL.minStakeUsdc ? `Enter ${usd(POOL.minStakeUsdc, 0)} or more` : amount > balance ? "Not enough USDC" : open ? `Stake ${usd(amount)}` : `Open pool · ${usd(amount)}`)}
          </button>
          <p className="mt-2.5 text-center text-[11px] text-dim">
            Payouts move until stakes close · no early cash out · {cfg.realMoney ? "real USDC" : "test USDC, no value"}
          </p>
        </div>
      )}

      {mine.map((p) => <MyPool key={p.address} g={g} p={p} stake={stakes[p.address]} busy={busy} run={run} />)}

      {msg && (
        <div className={`toast-in mx-5 mb-5 rounded-lg px-3 py-2.5 text-[12px] font-semibold ${msg.ok ? "bg-up/10 text-up" : "bg-down/10 text-down"}`}>
          {msg.ok ? "✓ " : ""}{msg.text}
          {msg.sig && <a className="ml-2 underline" href={cfg.explorerTx(msg.sig)} target="_blank" rel="noreferrer">View transaction</a>}
        </div>
      )}
    </div>
  );
}

/** What the wallet has in a pool that no longer takes stakes. */
function MyPool({ g, p, stake, busy, run }: { g: GameView; p: PoolView; stake: { home: number; away: number }; busy: string | null; run: (label: string, f: () => Promise<string>) => void }) {
  const t = useTrader();
  const now = Date.now() / 1000;
  const vault = new PublicKey(p.address);
  const total = stake.home + stake.away;
  const payout = (s: Side) => poolPayout(stake[s], s === "home" ? p.homeUsdc : p.awayUsdc, s === "home" ? p.awayUsdc : p.homeUsdc, true);
  const won = p.winner ? payout(p.winner) : 0;
  const starting = !p.launched && !p.refunding && p.homeUsdc > 0 && p.awayUsdc > 0 && now < p.commitEndTs + POOL.closeBeforeStartSecs + POOL.launchUntilAfterStartSecs;
  const btn = "mt-3 h-11 w-full rounded-xl bg-up font-bold text-black disabled:opacity-60";
  return (
    <div className="border-t border-line p-5 text-[13px]">
      <div className="flex justify-between">
        <span className="text-muted">Your stake</span>
        <span className="tabular font-semibold">
          {(["away", "home"] as const).filter((s) => stake[s] > 0).map((s) => `${usd(stake[s])} ${sideLabel(g, s)}`).join(" · ")}
        </span>
      </div>
      {p.voided ? (
        <button disabled={!!busy} className={btn} onClick={() => run("Stake returned", () => t.client!.send.claimBet(vault))}>{busy ?? `Take back ${usd(total)}`}</button>
      ) : p.settled ? (
        won > 0 ? (
          <button disabled={!!busy} className={btn} onClick={() => run("Winnings claimed", () => t.client!.send.claimBet(vault))}>{busy ?? `Claim ${usd(won)}`}</button>
        ) : (
          <p className="mt-2 text-muted">This side didn&apos;t win.</p>
        )
      ) : p.launched ? (
        <p className="mt-2 text-muted">
          In play. {(["away", "home"] as const).filter((s) => stake[s] > 0).map((s) => `Pays ${usd(payout(s))} on ${sideLabel(g, s)}`).join(", ")}. Settles after the final score and a 30-minute correction window.
        </p>
      ) : starting ? (
        <p className="mt-2 text-muted">Stakes are closed. The pool is starting.</p>
      ) : (
        <>
          <p className="mt-2 text-muted">This pool didn&apos;t start, so your stake is yours to take back.</p>
          <button disabled={!!busy} className={btn} onClick={() => run("Stake returned", () => t.client!.send.refundBet(vault))}>{busy ?? `Refund ${usd(total)}`}</button>
        </>
      )}
    </div>
  );
}
