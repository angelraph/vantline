"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useStats } from "@/lib/useGames";
import type { ArenaTotals } from "@/lib/server/rewind";
import { useCluster } from "@/lib/cluster";
import { getClusterConfig } from "@vantline/config";
import { CountUp } from "@/components/ui";
import { ReplayReport } from "@/components/ReplayReport";
import { ago, usd } from "@/lib/format";

export default function Stats() {
  const { data, error } = useStats();
  const { cfg } = useCluster();
  const proof = getClusterConfig(cfg.scoreFeedCluster);
  const tiles = [
    { k: "Games on-chain", v: data?.gamesOnChain ?? 0, note: "ScoreFeed game accounts" },
    { k: "Markets opened", v: data?.marketsOpened ?? 0, note: "pm-AMM markets linked to games" },
    { k: "Verified score updates", v: data?.scoreUpdates ?? 0, note: "post_update instructions" },
    { k: "Finals recorded", v: data?.finals ?? 0, note: "two-source quorum" },
    { k: "Shield rebalances", v: data?.shieldRebalances ?? 0, note: "score + rebalance in one tx" },
    { k: "Captured by the shield", v: data?.lvrRecapturedUsdc ?? 0, note: "value snipers would have taken", prefix: "$", d: 2 },
    { k: "Liquidity in open markets", v: data?.liquidityUsdc ?? 0, note: "pool value right now", prefix: "$" },
  ];
  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-6 sm:px-6">
      <p className="text-[12px] font-bold uppercase tracking-[0.18em] text-brand">{cfg.label}</p>
      <h1 className="mt-1 font-display text-3xl font-bold italic tracking-tight sm:text-4xl">On-chain stats</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-muted">The live numbers are read straight from Solana and can be checked on the explorer. The replay below is a simulation run on the same recorded games.</p>
      {cfg.realMoney && <p className="mt-3 text-[13px] text-warn">Score proofs are read from the devnet ScoreFeed program until a mainnet feed is deployed.</p>}

      {error && <div className="mt-6 rounded-xl border border-down/30 bg-down/5 p-4 text-[13px] text-down">Couldn&apos;t load stats: {error}</div>}
      <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((t, i) => (
          <div key={t.k} className={`card p-5 ${i === 5 ? "border-up/30 bg-up/5" : ""}`}>
            <div className="text-[12px] font-semibold text-muted">{t.k}</div>
            <div className={`mt-2 font-display text-3xl font-extrabold italic ${i === 5 ? "text-up" : ""}`}>{data ? <CountUp to={t.v} prefix={t.prefix} decimals={t.d ?? 0} /> : <span className="skeleton inline-block h-8 w-20 rounded" />}</div>
            <div className="mt-1 text-[11px] text-dim">{t.note}</div>
          </div>
        ))}
        <a href={proof.explorerAccount(proof.scoreFeedProgram)} target="_blank" rel="noreferrer" className="card card-hover flex flex-col justify-between p-5">
          <div className="text-[12px] font-semibold text-muted">ScoreFeed program</div>
          <div className="mt-2 break-all font-mono text-[12px] text-[#c4b0ff]">{proof.scoreFeedProgram}</div>
          <div className="mt-1 text-[11px] text-dim">Open on explorer ↗</div>
        </a>
      </div>

      <LiveAB />
      <ReplayReport />

      <h2 className="mt-12 text-[18px] font-bold">Latest on-chain activity</h2>
      <div className="card mt-4 divide-y divide-line overflow-hidden">
        {!data && <div className="skeleton h-40" />}
        {data?.recent.length === 0 && <p className="p-6 text-[14px] text-muted">No activity yet. Updates appear here as soon as games go live.</p>}
        {data?.recent.map((r) => (
          <div key={r.sig + r.kind} className="flex items-center gap-3 px-4 py-3 text-[13px]">
            <span className={`w-20 shrink-0 rounded-md px-2 py-0.5 text-center text-[11px] font-bold ${r.kind === "final" ? "bg-warn/15 text-warn" : r.capUsdc !== undefined ? "bg-up/15 text-up" : "bg-panel-3 text-muted"}`}>
              {r.kind === "final" ? "FINAL" : r.capUsdc !== undefined ? "SHIELD" : r.kind === "score" ? "SCORE" : r.kind === "market" ? "MARKET" : "GAME"}
            </span>
            <Link href={`/game/${r.gameId}`} className="min-w-0 flex-1 truncate font-semibold hover:underline">{r.label}</Link>
            {r.capUsdc !== undefined && <span className="tabular hidden text-up sm:inline">+{usd(r.capUsdc)} to LPs</span>}
            <a href={proof.explorerTx(r.sig)} target="_blank" rel="noreferrer" className="shrink-0 text-[12px] text-muted hover:text-text">{r.ts ? ago(r.ts) : "tx"} ↗</a>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The Shield Arena, measured: what the same house sniper took from open twins and from shielded pools. */
function LiveAB() {
  const [a, setA] = useState<ArenaTotals | null>(null);
  useEffect(() => {
    fetch("/api/arena").then((r) => (r.ok ? r.json() : null)).then(setA).catch(() => {});
  }, []);
  const dev = getClusterConfig("devnet");
  if (!a || a.rounds === 0) return null;
  const saved = a.takenOpenUsdc > 0 ? 1 - a.takenShieldUsdc / a.takenOpenUsdc : 0;
  return (
    <div className="mt-12">
      <h2 className="text-[18px] font-bold">Live A/B: the Shield Arena</h2>
      <p className="mt-1 max-w-2xl text-[14px] text-muted">Every Rewind round runs two pools on the same game: one shielded, one open. A house sniper trades both after every score. These are its real takings on devnet, not a simulation.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="card border-down/30 bg-down/5 p-5">
          <div className="text-[12px] font-semibold text-muted">Taken from open pools</div>
          <div className="mt-2 font-display text-3xl font-extrabold italic text-down"><CountUp to={a.takenOpenUsdc} prefix="$" decimals={2} /></div>
        </div>
        <div className="card border-up/30 bg-up/5 p-5">
          <div className="text-[12px] font-semibold text-muted">Taken from shielded pools</div>
          <div className="mt-2 font-display text-3xl font-extrabold italic text-up"><CountUp to={a.takenShieldUsdc} prefix="$" decimals={2} /></div>
        </div>
        <div className="card p-5">
          <div className="text-[12px] font-semibold text-muted">Kept by the shield</div>
          <div className="mt-2 font-display text-3xl font-extrabold italic">{Math.round(saved * 100)}%</div>
          <div className="mt-1 text-[11px] text-dim">{a.rounds} {a.rounds === 1 ? "round" : "rounds"}, {a.looks} sniper looks</div>
        </div>
      </div>
      <div className="card mt-3 divide-y divide-line overflow-hidden">
        {a.last.map((r) => (
          <div key={r.sig} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
            <Link href="/rewind" className="w-24 font-semibold hover:underline">Round {r.id}</Link>
            <span className="tabular flex-1 text-muted">open <b className="text-down">{usd(r.takenOpenUsdc)}</b> · shielded <b className="text-up">{usd(r.takenShieldUsdc)}</b></span>
            <a href={dev.explorerTx(r.sig)} target="_blank" rel="noreferrer" className="text-[12px] text-muted hover:text-text">tx ↗</a>
          </div>
        ))}
      </div>
    </div>
  );
}