"use client";
import { use } from "react";
import { useGame } from "@/lib/useGames";
import { LEAGUES } from "@vantline/model";
import { LiveBadge, Score, TeamBadge, homeProbBps, sideLabel, statusText } from "@/components/ui";

export default function Embed({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = useGame(id);
  if (error && !data) return <div className="p-4 text-[13px] text-muted">Game unavailable.</div>;
  if (!data) return <div className="skeleton m-2 h-[230px] rounded-2xl" />;
  const g = data.game;
  const p = homeProbBps(g);
  const href = `${typeof window !== "undefined" ? location.origin : ""}/game/${g.gameId}`;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="m-2 block overflow-hidden rounded-2xl border border-line bg-panel">
      <div className="flex items-center justify-between px-4 pt-3 text-[11px] font-semibold text-dim">
        <span className="flex items-center gap-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/vantline-mark.png" alt="" className="h-4 w-auto" /> Vantline · {LEAGUES[g.sport].label}
        </span>
        {g.status === "live" ? <LiveBadge label={statusText(g)} /> : <span>{statusText(g)}</span>}
      </div>
      <div className="space-y-2 px-4 py-3">
        {(["away", "home"] as const).map((s) => (
          <div key={s} className="flex items-center gap-2.5">
            <TeamBadge abbr={s === "home" ? g.home : g.away} logo={s === "home" ? g.homeLogo : g.awayLogo} color={s === "home" ? g.homeColor : g.awayColor} size={26} />
            <span className="flex-1 truncate text-[15px] font-semibold">{s === "home" ? g.homeName : g.awayName}</span>
            {g.status !== "scheduled" && <Score value={s === "home" ? g.homeScore : g.awayScore} className="text-[18px] font-bold" />}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 px-4 pb-3">
        {(["away", "home"] as const).map((s) => {
          const bps = s === "home" ? p : 10_000 - p;
          const c = s === "home" ? g.homeColor : g.awayColor;
          return (
            <div key={s} className="flex h-10 items-center justify-between rounded-lg border px-3 text-[13px] font-bold" style={{ borderColor: `${c}66`, background: `${c}22` }}>
              <span>{sideLabel(g, s)}</span>
              <span className="tabular">{Math.round(bps / 100)}¢</span>
            </div>
          );
        })}
      </div>
      <div className="border-t border-line px-4 py-2 text-center text-[11px] font-semibold text-muted">Trade live on Vantline →</div>
    </a>
  );
}
