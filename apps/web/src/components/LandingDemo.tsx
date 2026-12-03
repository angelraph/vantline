"use client";
import { useEffect, useMemo, useState } from "react";
import { homeWinProb } from "@vantline/model";

/**
 * A scripted fourth quarter that plays on a loop: each basket moves the fair price,
 * and the shield moves the pool there in the same transaction. Prices use the real model.
 */
type Ev = { t: number; team: "home" | "away"; pts: number; play: string };
const SCRIPT: Ev[] = [
  { t: 690, team: "away", pts: 3, play: "Corner three off the inbound" },
  { t: 640, team: "home", pts: 2, play: "Driving layup, and one" },
  { t: 610, team: "home", pts: 1, play: "Free throw is good" },
  { t: 560, team: "away", pts: 2, play: "Mid-range pull-up" },
  { t: 505, team: "home", pts: 3, play: "Step-back three from the wing" },
  { t: 450, team: "home", pts: 2, play: "Alley-oop in transition" },
  { t: 395, team: "away", pts: 3, play: "Deep three beats the shot clock" },
  { t: 330, team: "home", pts: 2, play: "Putback dunk" },
  { t: 270, team: "away", pts: 2, play: "Floater over the big" },
  { t: 205, team: "home", pts: 3, play: "Transition three" },
  { t: 150, team: "away", pts: 2, play: "Cut to the rim" },
  { t: 95, team: "home", pts: 2, play: "Pull-up jumper" },
  { t: 40, team: "away", pts: 3, play: "Three to cut it to one" },
  { t: 12, team: "home", pts: 2, play: "Two free throws ice it" },
];
const START = { home: 96, away: 99 };
const STEP_MS = 1900;

export function LandingDemo() {
  const [i, setI] = useState(-1);
  const [shield, setShield] = useState(false);
  useEffect(() => {
    const id = setInterval(() => setI((x) => (x + 1 > SCRIPT.length + 2 ? -1 : x + 1)), STEP_MS);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (i < 0 || i >= SCRIPT.length) return;
    setShield(true);
    const t = setTimeout(() => setShield(false), 900);
    return () => clearTimeout(t);
  }, [i]);

  const frames = useMemo(() => {
    let h = START.home, a = START.away;
    const out = [{ t: 720, h, a, p: homeWinProb({ sport: "nba", homeScore: h, awayScore: a, secsLeft: 720, homeSpread: -3 }), play: "Fourth quarter tips off" }];
    for (const e of SCRIPT) {
      if (e.team === "home") h += e.pts; else a += e.pts;
      out.push({ t: e.t, h, a, p: homeWinProb({ sport: "nba", homeScore: h, awayScore: a, secsLeft: e.t, homeSpread: -3 }), play: e.play });
    }
    return out;
  }, []);
  const k = Math.max(0, Math.min(frames.length - 1, i + 1));
  const f = frames[k];
  const prev = frames[Math.max(0, k - 1)];
  const W = 520, H = 170;
  const sx = (t: number) => ((720 - t) / 720) * W;
  const sy = (p: number) => 8 + (H - 16) * (1 - p);
  const path = frames.slice(0, k + 1).map((fr, j) => `${j ? "L" : "M"}${sx(fr.t).toFixed(1)},${sy(fr.p).toFixed(1)}`).join(" ");
  const up = f.p >= prev.p;
  const clock = `${Math.floor(f.t / 60)}:${String(f.t % 60).padStart(2, "0")}`;

  return (
    <div className="relative overflow-hidden rounded-3xl border border-line-2 bg-panel/90 shadow-2xl ring-glow backdrop-blur">
      <div className="flex items-center justify-between border-b border-line px-5 py-3 text-[12px] font-semibold">
        <span className="flex items-center gap-2 text-live"><span className="relative inline-flex h-2 w-2"><span className="live-ping relative inline-flex h-2 w-2 rounded-full bg-live" /></span> LIVE · Q4 {clock}</span>
        <span className="text-dim">Replay demo</span>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-5 py-5">
        <div>
          <div className="text-[12px] font-semibold text-muted">Away</div>
          <div className="font-display text-xl font-bold italic">Comets</div>
        </div>
        <div className="whitespace-nowrap font-display text-4xl font-extrabold italic tracking-tight sm:text-5xl">
          <span key={`a${f.a}`} className="score-pop tabular inline-block">{f.a}</span>
          <span className="mx-2 text-dim">-</span>
          <span key={`h${f.h}`} className="score-pop tabular inline-block">{f.h}</span>
        </div>
        <div className="text-right">
          <div className="text-[12px] font-semibold text-muted">Home</div>
          <div className="font-display text-xl font-bold italic">Harbor</div>
        </div>
      </div>
      <div className="px-5">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-36 w-full" preserveAspectRatio="none">
          <line x1="0" x2={W} y1={sy(0.5)} y2={sy(0.5)} stroke="var(--line)" strokeDasharray="4 5" />
          <path d={path} fill="none" stroke="url(#demoGrad)" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          <defs>
            <linearGradient id="demoGrad" x1="0" x2="1"><stop offset="0" stopColor="#8b5cf6" /><stop offset="1" stopColor="#c84cf0" /></linearGradient>
          </defs>
          <circle cx={sx(f.t)} cy={sy(f.p)} r="6" fill="#c84cf0" />
          {shield && <circle cx={sx(f.t)} cy={sy(f.p)} r="14" fill="none" stroke="var(--up)" strokeWidth="2" className="live-dot" />}
        </svg>
      </div>
      <div className="grid grid-cols-2 gap-2 px-5 pt-2">
        <div className={`rounded-xl border border-line px-3 py-2.5 transition ${!up ? "flash-up" : ""}`}>
          <div className="text-[11px] font-semibold text-muted">Comets</div>
          <div className="tabular text-xl font-extrabold">{Math.round((1 - f.p) * 100)}¢</div>
        </div>
        <div className={`rounded-xl border border-line px-3 py-2.5 transition ${up ? "flash-up" : ""}`}>
          <div className="text-[11px] font-semibold text-muted">Harbor</div>
          <div className="tabular text-xl font-extrabold">{Math.round(f.p * 100)}¢</div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2 border-t border-line px-5 py-3 text-[12px]">
        <span className={`rounded-md px-1.5 py-0.5 font-bold transition ${shield ? "bg-up/20 text-up" : "bg-panel-3 text-dim"}`}>SHIELD</span>
        <span className="truncate text-muted">{shield ? "Score verified · pool moved to fair value in the same transaction" : f.play}</span>
      </div>
    </div>
  );
}
