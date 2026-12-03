"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { MarketAccount, SwapDirection } from "@pm-amm/sdk";
import { mapAnchorError } from "@pm-amm/sdk";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useTrader } from "@/lib/trading";
import { useCluster } from "@/lib/cluster";
import { marketState, minOutput, quoteSwap } from "@/lib/pm-amm-helpers";
import type { GameView } from "@/lib/types";
import { pct, usd } from "@/lib/format";
import { isSoccer } from "@vantline/model";
import { TeamBadge, opensText, sideLabel, sideName } from "./ui";

type Side = "home" | "away";
type Tab = "buy" | "sell";
const QUICK = [1, 5, 10, 100];

export function TradePanel({ g, onTraded, initialSide = "home", slippageBps = 150, pollMs = 6000 }: { g: GameView; onTraded: () => void; initialSide?: Side; slippageBps?: number; pollMs?: number }) {
  const t = useTrader();
  const { cfg } = useCluster();
  const { setVisible } = useWalletModal();
  const [tab, setTab] = useState<Tab>("buy");
  const [side, setSide] = useState<Side>(initialSide);
  const [amountStr, setAmountStr] = useState("");
  const [remember, setRemember] = useState(false);
  const [m, setM] = useState<MarketAccount | null>(null);
  const [pos, setPos] = useState({ yes: 0, no: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);
  const market = useMemo(() => (g.market ? new PublicKey(g.market.address) : null), [g.market?.address]);
  const amount = Number(amountStr) || 0;

  useEffect(() => setSide(initialSide), [initialSide]);
  useEffect(() => {
    const s = localStorage.getItem("vantline-stake");
    if (s) (setAmountStr(s), setRemember(true));
  }, []);
  useEffect(() => {
    if (remember && amountStr) localStorage.setItem("vantline-stake", amountStr);
    if (!remember) localStorage.removeItem("vantline-stake");
  }, [remember, amountStr]);

  const load = useCallback(async () => {
    if (!market) return;
    const acct = await t.readClient.fetchMarket(market);
    setM(acct);
    if (t.publicKey) {
      const yes = getAssociatedTokenAddressSync(t.readClient.yesMint(market), t.publicKey);
      const no = getAssociatedTokenAddressSync(t.readClient.noMint(market), t.publicKey);
      const infos = await t.connection.getMultipleParsedAccounts([yes, no]);
      const amt = (i: number) => Number((infos.value[i]?.data as any)?.parsed?.info?.tokenAmount?.amount ?? 0);
      setPos({ yes: amt(0), no: amt(1) });
    }
  }, [market, t.readClient, t.publicKey, t.connection]);

  useEffect(() => {
    load().catch(() => {});
    const id = setInterval(() => load().catch(() => {}), pollMs);
    return () => clearInterval(id);
  }, [load, pollMs, g.market?.priceBps]);

  if (!g.market || !market) {
    return (
      <div className="card p-5">
        <div className="flex items-center gap-2 text-[14px] font-semibold"><span className="h-2 w-2 rounded-full bg-warn" /> Market not open yet</div>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">
          {g.status === "final"
            ? "This game didn't have a market."
            : cfg.realMoney
              ? "There is no mainnet market for this game yet. The odds shown are the model's fair value. " + (cfg.pools ? "You can stake against other players in the pool below." : "Switch to devnet to trade with test USDC.")
              : `This market opens ${opensText(g)}, seeded at the pregame line. The odds shown now are the model's fair value.`}
        </p>
      </div>
    );
  }

  const state = m ? marketState(m) : null;
  const open = !!state && !state.resolved && !state.expired;
  const dir: SwapDirection = side === "home" ? "usdcToYes" : "usdcToNo";
  const quote = m && open && amount > 0 ? safeQuote(m, dir, Math.round(amount * 1e6)) : null;
  const payout = quote ? quote.out / 1e6 : 0;
  const homeBps = g.market.priceBps;
  const sellDir: SwapDirection = side === "home" ? "yesToUsdc" : "noToUsdc";
  const held = side === "home" ? pos.yes : pos.no;
  const sellQuote = m && open && held > 0 ? safeQuote(m, sellDir, held) : null;
  const winnerTokens = state?.resolved ? (state.winner === "yes" ? pos.yes : state.winner === "no" ? pos.no : 0) : 0;
  const balance = t.balances?.usdc ?? 0;

  async function run(label: string, f: () => Promise<string>) {
    if (!t.client) return setVisible(true);
    setBusy(label);
    setMsg(null);
    try {
      const sig = await f();
      setMsg({ ok: true, text: `${label}`, sig });
      // The trade is done; a failed refresh must not be reported as a failed trade.
      await Promise.all([load(), t.refresh()]).catch(() => {});
      onTraded();
    } catch (e: any) {
      const mapped = mapAnchorError(e);
      setMsg({ ok: false, text: mapped?.name === "SlippageExceeded" ? "The price moved while your trade was on its way, so it was cancelled. Nothing was spent." : mapped ? `${mapped.name}${mapped.msg ? `: ${mapped.msg}` : ""}` : (e?.message ?? String(e)).slice(0, 160) });
    } finally {
      setBusy(null);
    }
  }

  const label = sideLabel(g, side);
  const buy = () =>
    run(`Bought ${label} for ${usd(amount)}`, async () => {
      const fresh = await t.readClient.fetchMarket(market);
      const q = quoteSwap(fresh!, dir, Math.round(amount * 1e6));
      return t.client!.send.swap(market, dir, Math.round(amount * 1e6), minOutput(q, slippageBps));
    });
  const sell = () =>
    run(`Cashed out ${label}`, async () => {
      const fresh = await t.readClient.fetchMarket(market);
      return t.client!.send.swap(market, sellDir, held, minOutput(quoteSwap(fresh!, sellDir, held), slippageBps + 50));
    });
  const claim = () => run("Winnings claimed", () => t.client!.send.claimWinnings(market));

  const teamColor = side === "home" ? g.homeColor : g.awayColor;
  // Between the final whistle and settlement the outcome is known: no new buys, cash out only.
  const settling = g.status === "final" && !state?.resolved;
  const curTab: Tab = settling ? "sell" : tab;
  // The scoreboard has moved on but the on-chain score hasn't: the pool price is out of date.
  const behind =
    g.status === "live" && !!g.onchain &&
    (g.onchain.homeScore !== g.homeScore || g.onchain.awayScore !== g.awayScore) &&
    Date.now() / 1000 - (g.onchain.updatedTs || g.startTs) > 120;

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line px-5 py-4">
        <TeamBadge abbr={side === "home" ? g.home : g.away} logo={side === "home" ? g.homeLogo : g.awayLogo} color={teamColor} size={32} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-bold">{g.awayName} @ {g.homeName}</div>
          <div className="text-[12px] text-muted">{isSoccer(g.sport) ? `Will ${g.homeName} win? · 90 minutes` : "Moneyline · winner incl. overtime"}</div>
        </div>
      </div>

      {state?.resolved ? (
        <div className="p-5">
          <p className="text-[14px]">Settled: <span className="font-bold">{sideName(g, state.winner === "yes" ? "home" : "away")}</span>{isSoccer(g.sport) && state.winner !== "yes" ? "." : " won."}</p>
          {winnerTokens > 0 ? (
            <button disabled={!!busy} onClick={claim} className="mt-4 h-12 w-full rounded-xl bg-up font-bold text-black disabled:opacity-60">{busy ?? `Claim ${usd(winnerTokens / 1e6)}`}</button>
          ) : (
            <p className="mt-2 text-[13px] text-muted">No winning position in this wallet.</p>
          )}
        </div>
      ) : (
        <div className="p-5">
          <div className="flex gap-5 border-b border-line text-[14px] font-bold">
            {((settling ? ["sell"] : ["buy", "sell"]) as Tab[]).map((x) => (
              <button key={x} onClick={() => setTab(x)} className={`relative pb-2.5 capitalize ${curTab === x ? "text-text" : "text-muted"}`}>
                {x === "sell" ? "Cash out" : "Buy"}
                {curTab === x && <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-brand-grad" />}
              </button>
            ))}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            {(["away", "home"] as const).map((s) => {
              const bps = s === "home" ? homeBps : 10_000 - homeBps;
              const c = s === "home" ? g.homeColor : g.awayColor;
              const active = side === s;
              return (
                <button
                  key={s}
                  onClick={() => setSide(s)}
                  className="rounded-xl border-2 px-3 py-2.5 text-left transition"
                  style={{ borderColor: active ? c : "var(--line)", background: active ? `${c}2a` : "var(--panel-2)" }}
                >
                  <div className="text-[12px] font-semibold text-muted">{sideLabel(g, s)}</div>
                  <div className="tabular text-[19px] font-extrabold">{Math.round(bps / 100)}¢</div>
                </button>
              );
            })}
          </div>

          {behind && (
            <p className="mt-3 rounded-lg bg-warn/10 px-3 py-2 text-[12px] leading-relaxed text-warn">
              On-chain score updates are running late for this game, so the pool price may not match the current score.
            </p>
          )}
          {settling && (
            <p className="mt-3 rounded-lg bg-panel-2 px-3 py-2 text-[12px] leading-relaxed text-muted">
              Final score is in. The market settles after the 30-minute correction window; until then you can cash out at the pool price, or wait and claim $1 per winning share.
            </p>
          )}
          {curTab === "buy" ? (
            <>
              <div className="mt-4 flex items-end justify-between">
                <span className="text-[13px] font-semibold text-muted">Amount</span>
                {t.kind !== "none" && <span className="text-[12px] text-dim">Balance {usd(balance)}</span>}
              </div>
              <div className="mt-1.5 flex items-center rounded-xl border border-line bg-panel-2 px-4 focus-within:border-brand/60">
                <span className="font-display text-3xl font-bold italic text-dim">$</span>
                <input
                  inputMode="decimal"
                  value={amountStr}
                  onChange={(e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && setAmountStr(e.target.value)}
                  placeholder="0"
                  className="tabular h-16 w-full bg-transparent pl-1 text-right font-display text-4xl font-bold italic outline-none placeholder:text-dim"
                  aria-label="Amount in USDC"
                />
              </div>
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {QUICK.map((q) => (
                  <button key={q} onClick={() => setAmountStr(String(+(amount + q).toFixed(2)))} className="rounded-lg bg-panel-2 py-2 text-[12px] font-bold text-muted hover:bg-panel-3 hover:text-text">+${q}</button>
                ))}
                <button onClick={() => setAmountStr(String(Math.floor(balance * 100) / 100))} className="rounded-lg bg-panel-2 py-2 text-[12px] font-bold text-muted hover:bg-panel-3 hover:text-text">Max</button>
              </div>
              <label className="mt-3 flex cursor-pointer items-center justify-between text-[12px] text-muted">
                Remember my stake
                <span className={`relative h-5 w-9 rounded-full transition ${remember ? "bg-up" : "bg-panel-3"}`} onClick={() => setRemember((r) => !r)}>
                  <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${remember ? "left-[18px]" : "left-0.5"}`} />
                </span>
              </label>

              <div className="mt-4 space-y-1.5 rounded-xl bg-panel-2 p-3.5 text-[13px]">
                <Row k="Avg price" v={quote && payout > 0 ? `${((amount / payout) * 100).toFixed(1)}¢` : "—"} />
                <Row k="Shares" v={quote ? payout.toFixed(2) : "—"} />
                <Row k="To win" v={quote ? usd(payout) : "—"} strong color="var(--up)" />
              </div>

              <button
                disabled={!!busy || !open || (t.kind !== "none" && (t.status !== "ready" || amount <= 0 || amount > balance))}
                onClick={buy}
                className="mt-4 h-12 w-full rounded-xl font-bold text-white shadow-lg transition hover:brightness-110 disabled:opacity-50"
                style={{ background: t.kind === "none" ? "linear-gradient(135deg,#8b5cf6,#c84cf0)" : teamColor }}
              >
                {busy ?? (t.kind === "none" ? "Connect wallet" : !open ? "Market closed" : t.status === "funding" || t.status === "loading" ? "Funding test wallet…" : t.status === "error" ? "Test wallet not funded" : amount > balance ? "Not enough USDC" : amount <= 0 ? "Enter an amount" : `Buy ${label} · ${usd(amount)}`)}
              </button>
            </>
          ) : (
            <div className="mt-4">
              <div className="space-y-1.5 rounded-xl bg-panel-2 p-3.5 text-[13px]">
                <Row k={`${label} shares held`} v={(held / 1e6).toFixed(2)} />
                <Row k="Cash out value now" v={sellQuote ? usd(sellQuote.out / 1e6) : "—"} strong color="var(--up)" />
                <Row k={isSoccer(g.sport) && side === "away" ? "Pays if so" : "Pays if they win"} v={usd(held / 1e6)} />
              </div>
              <button disabled={!!busy || !open || held === 0} onClick={sell} className="mt-4 h-12 w-full rounded-xl bg-brand-grad font-bold text-white disabled:opacity-50">
                {busy ?? (held === 0 ? `No ${label} shares` : `Cash out · ${usd((sellQuote?.out ?? 0) / 1e6)}`)}
              </button>
            </div>
          )}
          <p className="mt-2.5 text-center text-[11px] text-dim">
            {pct(side === "home" ? homeBps : 10_000 - homeBps)} implied · 2% fee on USDC trades · {cfg.realMoney ? "real USDC" : "test USDC, no value"}
          </p>

          {(pos.yes > 0 || pos.no > 0) && (
            <div className="mt-4 flex items-center justify-between rounded-xl border border-line px-3.5 py-2.5 text-[12px]">
              <span className="text-muted">Your position</span>
              <span className="tabular font-semibold">
                {pos.yes > 0 && <span style={{ color: g.homeColor }}>{(pos.yes / 1e6).toFixed(2)} {g.home}</span>}
                {pos.yes > 0 && pos.no > 0 && <span className="text-dim"> · </span>}
                {pos.no > 0 && <span style={{ color: g.awayColor }}>{(pos.no / 1e6).toFixed(2)} {sideLabel(g, "away")}</span>}
              </span>
            </div>
          )}
        </div>
      )}

      {msg && (
        <div className={`toast-in mx-5 mb-5 rounded-lg px-3 py-2.5 text-[12px] font-semibold ${msg.ok ? "bg-up/10 text-up" : "bg-down/10 text-down"}`}>
          {msg.ok ? "✓ " : ""}{msg.text}
          {msg.sig && <a className="ml-2 underline" href={cfg.explorerTx(msg.sig)} target="_blank" rel="noreferrer">View transaction</a>}
        </div>
      )}
      {t.kind === "burner" && t.status === "error" && (
        <p className="px-5 pb-4 text-[12px] leading-relaxed text-down">
          Test wallet can&apos;t trade yet: {t.error}. Retrying automatically.{" "}
          <button onClick={t.retryFunding} className="font-semibold underline">Try now</button>
          {t.publicKey && (
            <> or send devnet SOL from <a className="font-semibold underline" href="https://faucet.solana.com" target="_blank" rel="noreferrer">faucet.solana.com</a> to <span className="break-all font-mono">{t.publicKey.toBase58()}</span></>
          )}
        </p>
      )}
    </div>
  );
}

function safeQuote(m: MarketAccount, dir: SwapDirection, amt: number) {
  try {
    const q = quoteSwap(m, dir, amt);
    return { out: q.out, fee: q.fee };
  } catch {
    return null;
  }
}

function Row({ k, v, strong, color }: { k: string; v: string; strong?: boolean; color?: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted">{k}</span>
      <span className={`tabular ${strong ? "font-bold" : "font-semibold"}`} style={color ? { color } : undefined}>{v}</span>
    </div>
  );
}
