"use client";
import { useMemo, useState } from "react";
import replay from "@/data/replay.json";
import { usd } from "@/lib/format";

type Game = (typeof replay.games)[number];

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Shield on vs off, replayed over real games the keeper recorded. */
export function ReplayReport() {
  const t = replay.totals;
  const [sel, setSel] = useState<string>(replay.games[0]?.key ?? "");
  const g = replay.games.find((x) => x.key === sel) ?? replay.games[0];
  const max = Math.max(...replay.games.map((x) => Math.max(x.lostToSnipers, x.recaptured)), 1);
  // Game date from the key ("nba:20261202:..."), so it reads the same on server and client.
  const ymd = replay.games[0]?.key.split(":")[1] ?? "";
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const night = ymd ? `${MONTHS[Number(ymd.slice(4, 6)) - 1]} ${Number(ymd.slice(6, 8))}` : "";

  if (!g) return null;
  return (
    <section className="mt-14">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="text-[12px] font-bold uppercase tracking-[0.18em] text-brand">Replay · simulation on recorded data</p>
          <h2 className="mt-1 font-display text-2xl font-bold italic tracking-tight sm:text-3xl">Shield on vs. shield off</h2>
        </div>
        <span className="text-[12px] text-dim">
          {t.games} NBA games · {night} · {t.updates - t.holes} score updates
        </span>
      </div>
      <p className="mt-2 max-w-3xl text-[14px] leading-relaxed text-muted">
        We took every verified score update the keeper posted and ran each game through the pm-AMM twice. Without the shield, the pool keeps the old price after a score and a sniper trades against it. With the shield, the score transaction moves the pool first.
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <div className="card border-down/30 bg-down/5 p-5">
          <div className="text-[12px] font-semibold text-muted">Shield off: taken by snipers</div>
          <div className="mt-2 font-display text-3xl font-extrabold italic text-down">−{usd(t.lostToSnipers, 0)}</div>
          <div className="mt-1 text-[12px] text-dim">{pct(t.lostToSnipers / t.depositUsdc)} of {usd(t.depositUsdc, 0)} in LP deposits, after {usd(t.sniperFees, 0)} in fees</div>
        </div>
        <div className="card border-up/30 bg-up/5 p-5">
          <div className="text-[12px] font-semibold text-muted">Shield on: kept from snipers</div>
          <div className="mt-2 font-display text-3xl font-extrabold italic text-up">+{usd(t.recaptured, 0)}</div>
          <div className="mt-1 text-[12px] text-dim">pool moved to fair value on every score, no fee</div>
        </div>
        <div className="card p-5">
          <div className="text-[12px] font-semibold text-muted">Live shield, same games</div>
          <div className="mt-2 font-display text-3xl font-extrabold italic">+{usd(t.liveRecaptured, 0)}</div>
          <div className="mt-1 text-[12px] text-dim">what the real shield transactions captured ({t.liveShieldUpdates} of them, from the keeper log), limited by inventory on the night</div>
        </div>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3 text-[12px] font-semibold text-muted">
            <span>Game</span>
            <span className="flex items-center gap-3">
              <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm bg-down" /> off</span>
              <span className="flex items-center gap-1"><i className="inline-block h-2 w-2 rounded-sm bg-up" /> on</span>
            </span>
          </div>
          <div className="divide-y divide-line">
            {replay.games.map((x) => (
              <button key={x.key} onClick={() => setSel(x.key)} className={`block w-full px-4 py-2.5 text-left transition hover:bg-panel-2 ${x.key === g.key ? "bg-panel-2" : ""}`}>
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-semibold">{x.away} @ {x.home}</span>
                  <span className="tabular text-[12px]"><span className="text-down">−{usd(x.lostToSnipers, 0)}</span> <span className="text-dim">/</span> <span className="text-up">+{usd(x.recaptured, 0)}</span></span>
                </div>
                <div className="mt-1.5 space-y-1">
                  <div className="h-1.5 rounded-full bg-down/80" style={{ width: `${(x.lostToSnipers / max) * 100}%` }} />
                  <div className="h-1.5 rounded-full bg-up/80" style={{ width: `${(x.recaptured / max) * 100}%` }} />
                </div>
              </button>
            ))}
          </div>
        </div>

        <GameDetail g={g} />
      </div>

      <details className="mt-4 text-[13px] text-muted">
        <summary className="cursor-pointer font-semibold text-text">How the replay works</summary>
        <p className="mt-2 max-w-3xl leading-relaxed">{replay.method}</p>
        <p className="mt-2 max-w-3xl leading-relaxed">
          Each pool starts with a {usd(g.depositUsdc, 0)} deposit at the first recorded fair price. The sniper makes the single most profitable trade after each score; fees go to the DAO and market creator, not to LPs. Run it yourself: <code className="rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[12px] text-text">cd keeper &amp;&amp; npx tsx src/replay.ts</code>
        </p>
      </details>
    </section>
  );
}

function GameDetail({ g }: { g: Game }) {
  const W = 560, H = 180;
  const pts = g.series as number[][];
  const { fair, stale } = useMemo(() => {
    if (pts.length < 2) return { fair: "", stale: "" };
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    const sx = (ts: number) => ((ts - t0) / Math.max(t1 - t0, 1)) * W;
    const sy = (p: number) => 6 + (H - 12) * (1 - p);
    // Fair price after each score, and the shield-off pool price that traders saw right after it.
    const fair = pts.map(([ts, f], i) => `${i ? "L" : "M"}${sx(ts).toFixed(1)},${sy(f).toFixed(1)}`).join(" ");
    const stale = pts.map(([ts, , s], i) => `${i ? "L" : "M"}${sx(ts).toFixed(1)},${sy(s).toFixed(1)}`).join(" ");
    return { fair, stale };
  }, [pts]);

  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-[15px] font-bold">
          {g.away} @ {g.home}
          {g.final && <span className="ml-2 text-[12px] font-semibold text-muted">Final {g.final.away}–{g.final.home}</span>}
        </div>
        <div className="text-[12px] text-muted">
          Average gap after a score: <span className="font-semibold text-down">{(g.avgStaleGapOff * 100).toFixed(1)} pts</span> off → <span className="font-semibold text-up">{(g.avgStaleGapOn * 100).toFixed(1)} pts</span> on
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-3 h-44 w-full">
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="var(--line)" strokeDasharray="4 5" />
        <path d={stale} fill="none" stroke="var(--down)" strokeWidth="1.6" strokeOpacity=".8" vectorEffect="non-scaling-stroke" />
        <path d={fair} fill="none" stroke="var(--up)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="mt-1 flex gap-4 text-[11px] text-dim">
        <span className="flex items-center gap-1"><i className="inline-block h-0.5 w-3 bg-up" /> fair price = shield-on pool</span>
        <span className="flex items-center gap-1"><i className="inline-block h-0.5 w-3 bg-down" /> shield-off pool when the score lands</span>
      </div>
      <div className="mt-4 text-[12px] font-semibold text-muted">Biggest snipes without the shield</div>
      <ul className="mt-2 space-y-1.5">
        {g.biggest.map((b, i) => (
          <li key={i} className="flex items-center justify-between gap-3 text-[12px]">
            <span className="min-w-0 truncate">{b.label}</span>
            <span className="tabular shrink-0 text-muted">
              {pct(b.from)} → {pct(b.to)} <span className="ml-1 font-semibold text-down">−{usd(b.sniperProfit)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
