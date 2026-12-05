"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { MarketAccount, SwapDirection } from "@pm-amm/sdk";
import { mapAnchorError } from "@pm-amm/sdk";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { getClusterConfig } from "@vantline/config";
import type { RewindRound } from "@/lib/server/rewind";
import { useTrader } from "@/lib/trading";
import { marketState, minOutput, quoteSwap } from "@/lib/pm-amm-helpers";
import { pct, short, usd } from "@/lib/format";

const cfg = getClusterConfig("devnet");
const STAKE = 10;
/** The keeper's default wait before the house sniper trades (SNIPER_DELAY). */
const SNIPER_DELAY = 6;

function bestBuy(m: MarketAccount, fairBps: number, stake: number) {
  const s = marketState(m);
  if (s.resolved || s.expired) return null;
  const fair = fairBps / 10_000;
  const dir: SwapDirection = fair > s.price ? "usdcToYes" : "usdcToNo";
  try {
    const q = quoteSwap(m, dir, stake * 1e6);
    const worth = (q.out / 1e6) * (dir === "usdcToYes" ? fair : 1 - fair);
    return { dir, q, edge: worth - stake, price: s.price };
  } catch {
    return null;
  }
}

/**
 * The Shield Arena. The same round runs in two pools: the shielded one moves to the new price in the
 * same transaction as each score, the open one waits for a trader. A house sniper hits both a few
 * seconds after every score; anyone can beat it to the open pool.
 */
export function ArenaPanel({ round, now, onTraded }: { round: RewindRound; now: number; onTraded: () => void }) {
  const a = round.arena!;
  const t = useTrader();
  const { setVisible } = useWalletModal();
  const twin = useMemo(() => new PublicKey(a.twin.address), [a.twin.address]);
  const [m, setM] = useState<MarketAccount | null>(null);
  const [pos, setPos] = useState({ yes: 0, no: 0 });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  const load = useCallback(async () => {
    setM(await t.readClient.fetchMarket(twin));
    if (!t.publicKey) return;
    const atas = [t.readClient.yesMint(twin), t.readClient.noMint(twin)].map((x) => getAssociatedTokenAddressSync(x, t.publicKey!));
    const infos = await t.connection.getMultipleParsedAccounts(atas);
    const amt = (i: number) => Number((infos.value[i]?.data as any)?.parsed?.info?.tokenAmount?.amount ?? 0);
    setPos({ yes: amt(0), no: amt(1) });
  }, [twin, t.readClient, t.publicKey, t.connection]);

  const last = round.updates.at(-1);
  const fairBps = last?.fairBps ?? round.start.fairBps;
  useEffect(() => {
    load().catch(() => {});
    const id = setInterval(() => load().catch(() => {}), 2500);
    return () => clearInterval(id);
  }, [load, last?.n, a.snipes.length]);

  const state = m ? marketState(m) : null;
  const open = !!state && !state.resolved && !state.expired;
  const openBps = state ? Math.round(state.price * 10_000) : a.twin.priceBps;
  const shieldBps = round.market.priceBps || fairBps;
  const buy = m && open ? bestBuy(m, fairBps, STAKE) : null;
  const firedFor = new Set(a.snipes.map((x) => x.n));
  const waiting = !!last && !firedFor.has(last.n) && open;
  const fireIn = last ? Math.max(0, Math.ceil(last.ts + SNIPER_DELAY - now)) : 0;
  const gap = !!buy && buy.edge >= 0.05;
  const side = buy?.dir === "usdcToYes" ? "Home" : "Away";
  const held = pos.yes + pos.no;
  const winner = state?.resolved ? (state.winner === "yes" ? pos.yes : state.winner === "no" ? pos.no : 0) : 0;

  async function run(label: string, f: () => Promise<string>) {
    if (!t.client) return setVisible(true);
    setBusy(label);
    setMsg(null);
    try {
      const sig = await f();
      setMsg({ ok: true, text: label, sig });
      await Promise.all([load(), t.refresh()]).catch(() => {});
      onTraded();
    } catch (e: any) {
      const mapped = mapAnchorError(e);
      setMsg({ ok: false, text: mapped?.name === "SlippageExceeded" ? "Someone got there first and the price moved. Nothing was spent." : mapped ? mapped.name : String(e?.message ?? e).split("\n")[0].slice(0, 140) });
    } finally {
      setBusy(null);
    }
  }
  const snipe = () => run(`Sniped ${side} for ${usd(STAKE)}`, async () => {
    const fresh = (await t.readClient.fetchMarket(twin))!;
    const b = bestBuy(fresh, fairBps, STAKE);
    if (!b) throw new Error("The pool is closed");
    return t.client!.send.swap(twin, b.dir, STAKE * 1e6, minOutput(b.q, 300));
  });
  const cashOut = () => run("Cashed out of the open pool", async () => {
    const fresh = (await t.readClient.fetchMarket(twin))!;
    const sells: [SwapDirection, number][] = [["yesToUsdc", pos.yes], ["noToUsdc", pos.no]].filter(([, n]) => (n as number) > 0) as any;
    let sig = "";
    for (const [d, n] of sells) sig = await t.client!.send.swap(twin, d, n, minOutput(quoteSwap(fresh, d, n), 300));
    return sig;
  });
  const claim = () => run("Winnings claimed", () => t.client!.send.claimWinnings(twin));

  const recent = [...a.snipes].reverse().slice(0, 5);
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h3 className="text-[16px] font-bold">Shield Arena</h3>
        <span className="text-[12px] text-muted">same round, two pools</span>
      </div>
      <div className="px-5 pt-4">
        <p className="text-[13px] leading-relaxed text-muted">
          The shielded pool moves to the new price in the same transaction as each score. Its twin, the open pool, waits for a trader.
          A house sniper hits both pools {SNIPER_DELAY} seconds after every score. You get the first shot.
        </p>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-panel-2 p-3">
            <div className="text-[11px] font-semibold text-muted">Fair price</div>
            <div className="tabular mt-0.5 text-[18px] font-extrabold">{pct(fairBps)}</div>
          </div>
          <div className="rounded-xl bg-up/10 p-3">
            <div className="text-[11px] font-semibold text-muted">Shielded</div>
            <div className="tabular mt-0.5 text-[18px] font-extrabold text-up">{pct(shieldBps)}</div>
          </div>
          <div className={`rounded-xl p-3 ${gap ? "bg-down/15 ring-1 ring-down/50" : "bg-panel-2"}`}>
            <div className="text-[11px] font-semibold text-muted">Open</div>
            <div className={`tabular mt-0.5 text-[18px] font-extrabold ${gap ? "text-down" : ""}`}>{state || a.twin.priceBps ? pct(openBps) : "…"}</div>
          </div>
        </div>
        <p className="mt-1.5 text-[11px] text-dim">Home team win price. Same game, same opening line, same liquidity.</p>
      </div>

      <div className="px-5 py-4">
        {open && gap ? (
          <div className="rounded-xl border border-down/40 bg-down/10 p-4">
            <div className="flex items-center justify-between text-[13px] font-bold">
              <span className="text-down">Snipe window open</span>
              <span className="tabular text-muted">{waiting ? (fireIn > 0 ? `house sniper in ${fireIn}s` : "house sniper firing") : "house sniper done"}</span>
            </div>
            <p className="mt-1 text-[13px] text-muted">The open pool still shows the old price. {usd(STAKE)} on {side} is worth about <b className="text-text">{usd(STAKE + buy!.edge)}</b> at the fair price.</p>
            <button disabled={!!busy || t.status !== "ready"} onClick={snipe} className="mt-3 w-full rounded-xl bg-down py-3 text-[15px] font-bold text-white transition hover:brightness-110 disabled:opacity-60">
              {busy?.startsWith("Sniped") ? "Sending…" : t.status === "ready" ? `Snipe it · ${usd(STAKE)} on ${side}` : "Setting up your test wallet…"}
            </button>
          </div>
        ) : (
          <p className="rounded-xl bg-panel-2 px-4 py-3 text-[13px] text-muted">
            {!open ? (state?.resolved ? "Both pools have settled." : "The open pool is closed.") : last ? "No gap to take right now. Wait for the next score." : "The window opens on the first score after the clock starts."}
          </p>
        )}
        {held > 0 && open && <button disabled={!!busy} onClick={cashOut} className="mt-2 w-full rounded-xl border border-line-2 py-2.5 text-[13px] font-bold hover:border-brand/60 disabled:opacity-60">Cash out of the open pool</button>}
        {winner > 0 && <button disabled={!!busy} onClick={claim} className="mt-2 w-full rounded-xl bg-up py-2.5 text-[13px] font-bold text-black disabled:opacity-60">Claim {usd(winner / 1e6)}</button>}
        {msg && (
          <p className={`mt-2 text-[12px] ${msg.ok ? "text-up" : "text-down"}`}>
            {msg.text}{msg.sig && <> · <a className="underline" href={cfg.explorerTx(msg.sig)} target="_blank" rel="noreferrer">tx</a></>}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 border-t border-line">
        <div className="border-r border-line p-4">
          <div className="text-[12px] font-semibold text-muted">Open pool lost</div>
          <div className="tabular mt-0.5 text-[22px] font-extrabold text-down">{usd(a.takenOpenUsdc)}</div>
          <div className="text-[11px] text-dim">to the house sniper</div>
        </div>
        <div className="p-4">
          <div className="text-[12px] font-semibold text-muted">Shielded pool lost</div>
          <div className="tabular mt-0.5 text-[22px] font-extrabold text-up">{usd(a.takenShieldUsdc)}</div>
          <div className="text-[11px] text-dim">after {a.looks} {a.looks === 1 ? "look" : "looks"} at both</div>
        </div>
      </div>
      {recent.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {recent.map((x) => (
            <li key={x.sig} className="flex items-center gap-2 px-5 py-2 text-[12px]">
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${x.pool === "open" ? "bg-down/15 text-down" : "bg-up/15 text-up"}`}>{x.pool}</span>
              <span className="flex-1 text-muted">Took {usd(x.edgeUsdc)} on {usd(x.inUsdc)}, at fair {pct(x.fairBps)}</span>
              <a className="text-muted hover:text-text" href={cfg.explorerTx(x.sig)} target="_blank" rel="noreferrer">tx ↗</a>
            </li>
          ))}
        </ul>
      )}
      <p className="border-t border-line px-5 py-2.5 text-[11px] text-dim">
        House sniper <a className="font-mono underline" href={cfg.explorerAccount(a.sniper)} target="_blank" rel="noreferrer">{short(a.sniper)}</a>. Its trades are left out of the leaderboard.
      </p>
    </div>
  );
}
