"use client";
import { useMemo, useState } from "react";
import type { GameView, HistoryItem } from "@/lib/types";
import { pct } from "@/lib/format";
import { SPORTS, isSoccer } from "@vantline/model";
import { clockText, homeProbBps, sideName } from "./ui";

type Range = "all" | "half" | "q";

/**
 * Win probability for both teams across the game, from on-chain ScoreFeed updates.
 * Green dots mark shield rebalances (pool moved to fair value in the same transaction).
 */
export function ProbChart({ g, history }: { g: GameView; history: HistoryItem[] }) {
  const [range, setRange] = useState<Range>("all");
  const [hover, setHover] = useState<number | null>(null);
  const W = 720, H = 240, PL = 8, PR = 64, PT = 12, PB = 12;
  const { periodSecs: per, periods, overtimeSecs } = SPORTS[g.sport];
  const total = per * periods;
  const soccer = isSoccer(g.sport);

  const series = useMemo(() => {
    const pts = history.filter((h) => h.kind === "score" || h.kind === "final");
    const xOf = (h: HistoryItem) => {
      if (h.kind === "final") return 1;
      const period = h.period ?? 1;
      const clock = (h.clockMs ?? 0) / 1000;
      const elapsed = period <= periods ? (period - 1) * per + (per - clock) : total + (period - periods - 1) * overtimeSecs + (overtimeSecs - clock);
      return Math.min(1, Math.max(0, elapsed / total));
    };
    const first = pts[0];
    const s = [{ x: 0, y: first?.shield ? first.shield.pb : (first?.fairBps ?? g.fairBps), h: undefined as HistoryItem | undefined }];
    for (const h of pts) s.push({ x: xOf(h), y: h.fairBps ?? 5000, h });
    if (g.status === "live") s.push({ x: Math.min(1, (s[s.length - 1]?.x ?? 0) + 0.002), y: homeProbBps(g), h: undefined });
    return s;
  }, [history, g, per, periods, overtimeSecs, total]);

  const x0 = range === "all" ? 0 : range === "half" ? Math.max(0, Math.min(0.5, (series[series.length - 1]?.x ?? 0) - 0.5)) : Math.max(0, (series[series.length - 1]?.x ?? 0) - 0.25);
  const view = series.filter((p) => p.x >= x0);
  const sx = (x: number) => PL + ((x - x0) / Math.max(0.0001, 1 - x0)) * (W - PL - PR);
  const sy = (bps: number) => PT + (H - PT - PB) * (1 - bps / 10_000);
  const path = (flip: boolean) => view.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(flip ? 10_000 - p.y : p.y).toFixed(1)}`).join(" ");
  const last = view[view.length - 1] ?? { x: 0, y: g.fairBps };
  const hp = hover !== null ? view[hover] : null;

  return (
    <div className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4 text-[13px] font-semibold">
          <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: g.awayColor }} />{sideName(g, "away")} <span className="tabular text-muted">{pct(10_000 - (hp?.y ?? last.y))}</span></span>
          <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: g.homeColor }} />{g.homeName} <span className="tabular text-muted">{pct(hp?.y ?? last.y)}</span></span>
        </div>
        <div className="flex gap-1 rounded-lg bg-panel-2 p-0.5 text-[12px] font-bold">
          {([["all", "Game"], ["half", "Half"], ...(soccer ? [] : [["q", "Qtr"]])] as [Range, string][]).map(([v, l]) => (
            <button key={v} onClick={() => setRange(v)} className={`rounded-md px-2.5 py-1 ${range === v ? "bg-panel-3 text-text" : "text-muted hover:text-text"}`}>{l}</button>
          ))}
        </div>
      </div>
      <div className="relative mt-3">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-56 w-full sm:h-64"
          preserveAspectRatio="none"
          role="img"
          aria-label="Win probability chart"
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
            const x = ((e.clientX - r.left) / r.width) * W;
            let best = 0;
            view.forEach((p, i) => Math.abs(sx(p.x) - x) < Math.abs(sx(view[best].x) - x) && (best = i));
            setHover(best);
          }}
        >
          {[2500, 5000, 7500].map((b) => (
            <g key={b}>
              <line x1={PL} x2={W - PR} y1={sy(b)} y2={sy(b)} stroke="var(--line)" strokeDasharray={b === 5000 ? "0" : "3 5"} />
              <text x={W - PR + 8} y={sy(b) + 4} fill="var(--dim)" fontSize="11">{b / 100}%</text>
            </g>
          ))}
          {Array.from({ length: periods - 1 }, (_, i) => (i + 1) / periods).map((q) => q > x0 && <line key={q} x1={sx(q)} x2={sx(q)} y1={PT} y2={H - PB} stroke="var(--line)" strokeOpacity=".7" />)}
          <path d={path(true)} fill="none" stroke={g.awayColor} strokeWidth="2.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          <path d={path(false)} fill="none" stroke={g.homeColor} strokeWidth="2.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          {view.map((p, i) => p.h?.shield && <circle key={i} cx={sx(p.x)} cy={sy(p.h.shield.pa)} r="3.5" fill="var(--up)" stroke="var(--panel)" strokeWidth="1.5" />)}
          <circle cx={sx(last.x)} cy={sy(last.y)} r="4.5" fill={g.homeColor} className={g.status === "live" ? "live-dot" : ""} />
          <circle cx={sx(last.x)} cy={sy(10_000 - last.y)} r="4.5" fill={g.awayColor} className={g.status === "live" ? "live-dot" : ""} />
          {hp && <line x1={sx(hp.x)} x2={sx(hp.x)} y1={PT} y2={H - PB} stroke="var(--muted)" strokeDasharray="2 3" />}
        </svg>
        {hp?.h && (
          <div className="pointer-events-none absolute left-2 top-2 rounded-lg border border-line bg-panel-2/95 px-3 py-2 text-[12px] shadow-xl">
            <div className="font-semibold">{g.away} {hp.h.awayScore} – {hp.h.homeScore} {g.home}</div>
            <div className="text-muted">{hp.h.kind === "final" ? "Final" : clockText(g.sport, hp.h.period, (hp.h.clockMs ?? 0) / 1000)}</div>
            {hp.h.shield && <div className="text-up">Shield moved pool {pct(hp.h.shield.pb)} → {pct(hp.h.shield.pa)}</div>}
          </div>
        )}
      </div>
      <div className="mt-1 flex justify-between pr-16 text-[11px] font-semibold text-dim">
        {range === "all" ? soccer ? (<><span>Kickoff</span><span>Half</span><span>Full time</span></>) : (<><span>Q1</span><span>Q2</span><span>Q3</span><span>Q4</span><span>End</span></>) : (<><span>Earlier</span><span>Now</span></>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-[11px] text-dim">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-up" /> Shield rebalance (on-chain)</span>
        <span>Line = fair value written to ScoreFeed with each verified score</span>
      </div>
      {series.length <= 1 && <p className="mt-2 text-[12px] text-muted">The chart fills in as verified scores land on-chain. Pregame fair value: {pct(g.fairBps)} {g.home}.</p>}
    </div>
  );
}
