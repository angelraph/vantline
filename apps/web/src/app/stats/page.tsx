"use client";
import Link from "next/link";
import { useStats } from "@/lib/useGames";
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
