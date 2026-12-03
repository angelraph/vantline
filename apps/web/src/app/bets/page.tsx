"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { poolPayout } from "@vantline/model";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useRecentGames } from "@/lib/useGames";
import { useTrader } from "@/lib/trading";
import { useCluster } from "@/lib/cluster";
import { fetchMarkets, marketState, quoteSwap } from "@/lib/pm-amm-helpers";
import type { GameView } from "@/lib/types";
import { LiveBadge, TeamBadge, sideName, statusText } from "@/components/ui";
import { short, usd } from "@/lib/format";

type Pos = { g: GameView; side: "home" | "away"; shares: number; value: number; resolved: boolean; won: boolean | null; pool?: { address: string; refund: boolean } };

export default function Bets() {
  const t = useTrader();
  const { cfg } = useCluster();
  const { setVisible } = useWalletModal();
  const { data } = useRecentGames();
  const [tab, setTab] = useState<"active" | "settled">("active");
  const [positions, setPositions] = useState<Pos[] | null>(null);

  const withMarket = (data?.games ?? []).filter((g) => g.market);
  const withPool = (data?.games ?? []).flatMap((g) => (g.pools ?? []).map((p) => ({ g, p })));
  const key = [...withMarket.map((g) => g.market!.address), ...withPool.map((x) => x.p.address)].join(",");

  const owner = t.publicKey?.toBase58();
  useEffect(() => setPositions(null), [owner, cfg.cluster]);
  useEffect(() => {
    if (!t.publicKey || !data) return setPositions(null);
    if (!key) return setPositions([]);
    let stop = false;
    (async () => {
      const out: Pos[] = [];
      const markets = withMarket.map((g) => new PublicKey(g.market!.address));
      const atas = markets.flatMap((m) => [getAssociatedTokenAddressSync(t.readClient.yesMint(m), t.publicKey!), getAssociatedTokenAddressSync(t.readClient.noMint(m), t.publicKey!)]);
      const infos = { value: [] as Awaited<ReturnType<typeof t.connection.getMultipleParsedAccounts>>["value"] };
      for (let i = 0; i < atas.length; i += 100) infos.value.push(...(await t.connection.getMultipleParsedAccounts(atas.slice(i, i + 100))).value);
      const accts = await fetchMarkets(t.readClient, markets);
      withMarket.forEach((g, i) => {
        const m = accts[i];
        const st = m ? marketState(m) : null;
        for (const [j, side] of [[0, "home"], [1, "away"]] as const) {
          const amt = Number((infos.value[i * 2 + j]?.data as any)?.parsed?.info?.tokenAmount?.amount ?? 0);
          if (amt <= 0) continue;
          let value = 0;
          try {
            if (m && st && !st.resolved && !st.expired) value = quoteSwap(m, side === "home" ? "yesToUsdc" : "noToUsdc", amt).out / 1e6;
          } catch {}
          const won = st?.resolved ? (st.winner === "yes") === (side === "home") : null;
          if (won) value = amt / 1e6;
          out.push({ g, side, shares: amt / 1e6, value, resolved: !!st?.resolved, won });
        }
      });
      const stakes: any[] = withPool.length
        ? await (t.readClient.program.account as any).betPosition.fetchMultiple(withPool.map((x) => t.readClient.betPosition(new PublicKey(x.p.address), t.publicKey!)))
        : [];
      withPool.forEach(({ g, p }, i) => {
        if (!stakes[i]) return;
        for (const side of ["home", "away"] as const) {
          const stake = Number(side === "home" ? stakes[i].yesAmount : stakes[i].noAmount) / 1e6;
          if (stake <= 0) continue;
          const [mine, other] = side === "home" ? [p.homeUsdc, p.awayUsdc] : [p.awayUsdc, p.homeUsdc];
          // Not launched within ten minutes of closing means it never will be.
          const refund = p.voided || p.refunding || (!p.launched && Date.now() / 1000 > p.commitEndTs + 600);
          const won = p.settled ? p.winner === side : null;
          const value = refund ? stake : won === false ? 0 : poolPayout(stake, mine, other, true);
          out.push({ g, side, shares: stake, value, resolved: p.settled && !p.voided, won: p.voided ? null : won, pool: { address: p.address, refund } });
        }
      });
      if (!stop) setPositions(out);
    })().catch(() => {}); // RPC busy: keep what is shown, the next poll tries again
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.publicKey?.toBase58(), key, data?.ts]);

  const active = (positions ?? []).filter((p) => !p.resolved);
  const settled = (positions ?? []).filter((p) => p.resolved);
  const list = tab === "active" ? active : settled;
  const totalValue = active.reduce((s, p) => s + (p.pool ? p.shares : p.value), 0);

  return (
    <div className="mx-auto max-w-3xl px-4 pb-10 pt-6 sm:px-6">
      <h1 className="font-display text-2xl font-bold italic tracking-tight sm:text-3xl">My bets</h1>

      <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
        <Tile k="Cash" v={t.balances ? usd(t.balances.usdc) : "—"} />
        <Tile k="Positions" v={usd(totalValue)} />
        <Tile k="Wallet" v={t.publicKey ? short(t.publicKey.toBase58(), 3) : "—"} href={t.publicKey ? cfg.explorerAccount(t.publicKey.toBase58()) : undefined} />
      </div>

      <div className="mt-6 flex border-b border-line text-[15px] font-bold">
        {(["active", "settled"] as const).map((x) => (
          <button key={x} onClick={() => setTab(x)} className={`relative flex-1 pb-3 capitalize ${tab === x ? "text-text" : "text-muted"}`}>
            {x} <span className="text-[12px] text-dim">{x === "active" ? active.length : settled.length}</span>
            {tab === x && <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-brand-grad" />}
          </button>
        ))}
      </div>

      {t.kind === "none" ? (
        <div className="card mt-6 p-10 text-center">
          <p className="font-semibold">Connect a wallet to see your bets.</p>
          <button onClick={() => setVisible(true)} className="mt-4 rounded-xl bg-brand-grad px-5 py-2.5 text-[14px] font-bold text-white">Connect wallet</button>
        </div>
      ) : positions === null ? (
        <div className="mt-6 space-y-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-32 rounded-2xl" />)}</div>
      ) : list.length === 0 ? (
        <div className="card mt-6 p-10 text-center">
          <p className="font-semibold">{tab === "active" ? "No open positions." : "Nothing settled yet."}</p>
          <p className="mt-1 text-[14px] text-muted">Pick a side on any live game and it shows up here.</p>
          <Link href="/markets" className="mt-4 inline-block rounded-xl bg-brand-grad px-5 py-2.5 text-[14px] font-bold text-white">Browse markets</Link>
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {list.map((p) => <BetCard key={`${p.pool?.address ?? p.g.gameId}-${p.side}`} p={p} />)}
        </div>
      )}
    </div>
  );
}

function BetCard({ p }: { p: Pos }) {
  const { g, side } = p;
  const name = sideName(g, side);
  const color = side === "home" ? g.homeColor : g.awayColor;
  return (
    <Link href={`/game/${g.gameId}?side=${side}`} className="card card-hover block overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <span className="flex items-center gap-2 text-[12px] font-bold">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/vantline-mark.png" alt="" className="h-4 w-auto" /> VANTLINE
        </span>
        {p.won === true && <span className="rounded-md bg-up px-2 py-0.5 text-[11px] font-extrabold text-black">WON</span>}
        {p.won === false && <span className="rounded-md bg-panel-3 px-2 py-0.5 text-[11px] font-extrabold text-muted">LOST</span>}
        {!p.resolved && (g.status === "live" ? <LiveBadge label={statusText(g)} /> : <span className="text-[11px] font-semibold text-dim">{statusText(g)}</span>)}
      </div>
      <div className="flex items-center gap-3 px-4 py-3.5">
        <TeamBadge abbr={side === "home" ? g.home : g.away} logo={side === "home" ? g.homeLogo : g.awayLogo} color={color} size={36} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16px] font-bold" style={{ color }}>{name}</div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-dim">{p.pool ? "Player pool" : "Moneyline"}</div>
          <div className="mt-0.5 truncate text-[13px] text-muted">{g.awayName} @ {g.homeName} {g.status !== "scheduled" && `· ${g.awayScore}-${g.homeScore}`}</div>
        </div>
        <div className="text-right">
          <div className="tabular text-[16px] font-extrabold">{p.pool ? usd(p.shares) : p.shares.toFixed(2)}</div>
          <div className="text-[11px] text-dim">{p.pool ? "stake" : "shares"}</div>
        </div>
      </div>
      <div className="flex justify-between bg-panel-2 px-4 py-2.5 text-[13px]">
        <span className="text-muted">{p.pool?.refund ? "Refund on game page" : p.resolved ? (p.won ? "Payout" : "Result") : p.pool ? "Pays, as stakes stand" : "Cash out value"}</span>
        <span className={`tabular font-bold ${p.won ? "text-up" : ""}`}>{p.resolved && !p.won ? "$0.00" : usd(p.value)}{p.won ? " · claim on game page" : ""}</span>
      </div>
    </Link>
  );
}

function Tile({ k, v, href }: { k: string; v: string; href?: string }) {
  const inner = (
    <>
      <div className="truncate text-[10px] font-bold uppercase tracking-wider text-dim sm:text-[11px]">{k}</div>
      <div className="tabular mt-1 truncate text-[14px] font-extrabold sm:text-[17px]">{v}</div>
    </>
  );
  return href ? <a href={href} target="_blank" rel="noreferrer" className="card card-hover block min-w-0 p-3 sm:p-4">{inner}</a> : <div className="card min-w-0 p-3 sm:p-4">{inner}</div>;
}
