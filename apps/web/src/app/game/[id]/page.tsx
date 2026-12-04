"use client";
import Link from "next/link";
import { Fragment, use, useEffect, useState } from "react";
import { useGame } from "@/lib/useGames";
import { useCluster } from "@/lib/cluster";
import { getClusterConfig } from "@vantline/config";
import type { GameView, HistoryItem } from "@/lib/types";
import { ProbChart } from "@/components/ProbChart";
import { ProofFeed } from "@/components/ProofFeed";
import { PoolPanel } from "@/components/PoolPanel";
import { LiquidityPanel } from "@/components/LiquidityPanel";
import { TradePanel } from "@/components/TradePanel";
import { LEAGUES, isSoccer } from "@vantline/model";
import { LiveBadge, Score, TeamBadge, homeProbBps, opensText, progress, sideLabel, sideName, statusText } from "@/components/ui";
import { pct, short, usd, sourcesLabel } from "@/lib/format";

type Tab = "proof" | "box" | "about";

export default function GamePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, reload } = useGame(id);
  const [side, setSide] = useState<"home" | "away">("home");
  const [tab, setTab] = useState<Tab>("proof");
  const [ticket, setTicket] = useState(false);
  useEffect(() => {
    const s = new URLSearchParams(location.search).get("side");
    if (s === "home" || s === "away") setSide(s);
  }, []);

  if (error && !data) return <div className="mx-auto max-w-7xl px-4 py-16 text-center text-muted sm:px-6">Couldn&apos;t load this game: {error}. <Link href="/markets" className="text-text underline">Back to markets</Link></div>;
  if (!data) return <GameSkeleton />;
  const { game: g, history } = data;

  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-4 sm:px-6">
      <nav className="flex items-center gap-2 text-[12px] font-semibold text-dim">
        <Link href="/markets" className="hover:text-text">Markets</Link><span>/</span>
        <Link href={`/scores?league=${g.sport}`} className="hover:text-text">{LEAGUES[g.sport].label}</Link><span>/</span>
        <span className="truncate text-muted">{g.away} @ {g.home}</span>
      </nav>

      <ScoreHeader g={g} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-6">
          <ProbChart g={g} history={history} />

          {/* market tabs */}
          <div className="card p-4 sm:p-5">
            <div className="no-scrollbar flex gap-2 overflow-x-auto">
              <span className="shrink-0 rounded-full bg-text px-3.5 py-1.5 text-[12px] font-bold text-bg">Game lines</span>
              <span className="shrink-0 rounded-full bg-panel-2 px-3.5 py-1.5 text-[12px] font-bold text-dim" title="Coming soon">1st half · soon</span>
              <span className="shrink-0 rounded-full bg-panel-2 px-3.5 py-1.5 text-[12px] font-bold text-dim" title="Coming soon">Next score · soon</span>
            </div>
            <div className="mt-4 grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2.5 text-[11px] font-bold uppercase tracking-wider text-dim sm:grid-cols-[1fr_120px_120px]">
              <span>Team</span><span className="hidden text-center sm:block">Fair value</span><span className="text-center">Moneyline</span>
              {(["away", "home"] as const).map((s) => {
                const p = homeProbBps(g);
                const bps = s === "home" ? p : 10_000 - p;
                const fair = s === "home" ? g.fairBps : 10_000 - g.fairBps;
                const c = s === "home" ? g.homeColor : g.awayColor;
                return (
                  <Fragment key={s}>
                    <div className="flex items-center gap-2.5 normal-case tracking-normal">
                      <TeamBadge abbr={s === "home" ? g.home : g.away} logo={s === "home" ? g.homeLogo : g.awayLogo} color={c} size={26} />
                      <span className="text-[14px] font-semibold text-text">{sideName(g, s)}</span>
                    </div>
                    <span className="tabular hidden text-center text-[14px] normal-case text-muted sm:block">{pct(fair)}</span>
                    <button
                      onClick={() => (setSide(s), setTicket(true))}
                      className="tabular h-11 rounded-lg border text-[15px] font-extrabold text-text transition hover:brightness-125"
                      style={{ borderColor: side === s ? c : `${c}55`, background: `${c}${side === s ? "40" : "1f"}` }}
                    >
                      {Math.round(bps / 100)}¢
                    </button>
                  </Fragment>
                );
              })}
            </div>
          </div>

          {/* tabs */}
          <div className="card overflow-hidden">
            <div className="flex gap-5 border-b border-line px-5 text-[14px] font-bold">
              {([["proof", "On-chain feed"], ["box", "Box score"], ["about", "Rules"]] as [Tab, string][]).map(([v, l]) => (
                <button key={v} onClick={() => setTab(v)} className={`relative py-3.5 ${tab === v ? "text-text" : "text-muted hover:text-text"}`}>
                  {l}
                  {tab === v && <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-brand-grad" />}
                </button>
              ))}
            </div>
            {tab === "proof" && <ProofFeed g={g} history={history} />}
            {tab === "box" && <BoxScore g={g} />}
            {tab === "about" && <Rules g={g} />}
          </div>

          <ResolutionCards g={g} history={history} />
        </div>

        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-4">
            <TradePanel g={g} onTraded={reload} initialSide={side} />
            <PoolPanel g={g} onDone={reload} />
            <LiquidityPanel g={g} onDone={reload} />
            <ShareCard g={g} />
          </div>
        </aside>
      </div>

      {/* mobile trade bar + bottom sheet */}
      <div className="fixed inset-x-0 bottom-[60px] z-30 border-t border-line bg-bg/95 p-3 backdrop-blur-xl lg:hidden">
        {g.status === "final" || g.status === "cancelled" ? (
          <button onClick={() => setTicket(true)} className="h-11 w-full rounded-xl border border-line-2 bg-panel-2 text-[14px] font-bold">
            {g.status === "cancelled" ? "Game cancelled" : g.market ? "Final · view or claim your position" : "Final"}
          </button>
        ) : (
        <div className="grid grid-cols-2 gap-2">
          {(["away", "home"] as const).map((s) => {
            const p = homeProbBps(g);
            const bps = s === "home" ? p : 10_000 - p;
            const c = s === "home" ? g.homeColor : g.awayColor;
            return (
              <button key={s} onClick={() => (setSide(s), setTicket(true))} className="h-11 rounded-xl text-[14px] font-bold text-white" style={{ background: c }}>
                {sideLabel(g, s)} {Math.round(bps / 100)}¢
              </button>
            );
          })}
        </div>
        )}
      </div>
      {ticket && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/60 lg:hidden" onClick={() => setTicket(false)}>
          <div className="slide-up max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-bg pb-[env(safe-area-inset-bottom)]" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto my-2 h-1 w-10 rounded-full bg-line-2" />
            <TradePanel g={g} onTraded={reload} initialSide={side} />
            <div className="mt-3"><PoolPanel g={g} onDone={reload} /></div>
            <div className="mt-3"><LiquidityPanel g={g} onDone={reload} /></div>
          </div>
        </div>
      )}
      <div className="h-20 lg:hidden" />
    </div>
  );
}


function ScoreHeader({ g }: { g: GameView }) {
  const p = homeProbBps(g);
  const live = g.status === "live";
  return (
    <section className="relative mt-4 overflow-hidden rounded-2xl border border-line">
      <div className="absolute inset-0" style={{ background: `linear-gradient(100deg, ${g.awayColor}40 0%, var(--panel) 38%, var(--panel) 62%, ${g.homeColor}40 100%)` }} />
      <div className="relative px-4 py-6 sm:px-8">
        <div className="mb-4 flex items-center justify-center gap-3 text-[12px] font-semibold text-muted">
          {live ? <LiveBadge label={statusText(g)} /> : <span className="rounded-md bg-panel-3 px-2 py-0.5 font-bold">{statusText(g)}</span>}
          {g.broadcast && <span>{g.broadcast}</span>}
          {g.venue && <span className="hidden sm:inline">· {g.venue}</span>}
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-8">
          <TeamSide g={g} side="away" />
          <div className="text-center">
            {g.status === "scheduled" ? (
              <div className="font-display text-3xl font-bold italic text-muted sm:text-4xl">VS</div>
            ) : (
              <div className={`font-display text-4xl font-extrabold italic tracking-tight sm:text-6xl ${live ? "" : "text-muted"}`}>
                <Score value={g.awayScore} /> <span className="text-dim">-</span> <Score value={g.homeScore} />
              </div>
            )}
          </div>
          <TeamSide g={g} side="home" />
        </div>
        {/* probability bar */}
        <div className="mx-auto mt-6 max-w-2xl">
          <div className="flex justify-between text-[12px] font-bold">
            <span style={{ color: g.awayColor === "#000000" ? "var(--text)" : undefined }}>{sideLabel(g, "away")} {pct(10_000 - p)}</span>
            <span className="text-dim">{g.market ? "market price" : "model fair value"}</span>
            <span>{pct(p)} {g.home}</span>
          </div>
          <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-panel-3">
            <div className="h-full transition-all duration-700" style={{ width: `${(10_000 - p) / 100}%`, background: g.awayColor }} />
            <div className="h-full flex-1 transition-all duration-700" style={{ background: g.homeColor }} />
          </div>
          {live && (
            <div className="mt-3 flex items-center gap-2 text-[12px] text-muted">
              <span className="font-semibold text-dim">Game</span>
              <div className="h-1 flex-1 rounded-full bg-panel-3"><div className="h-full rounded-full bg-brand-grad" style={{ width: `${progress(g) * 100}%` }} /></div>
            </div>
          )}
          {g.lastPlay && live && <p className="mt-2 truncate text-center text-[13px] text-muted">“{g.lastPlay}”</p>}
        </div>
      </div>
    </section>
  );
}

function TeamSide({ g, side }: { g: GameView; side: "home" | "away" }) {
  const h = side === "home";
  return (
    <div className={`flex flex-col items-center gap-2 text-center sm:flex-row sm:gap-4 ${h ? "sm:flex-row-reverse sm:text-right" : "sm:text-left"}`}>
      <TeamBadge abbr={h ? g.home : g.away} logo={h ? g.homeLogo : g.awayLogo} color={h ? g.homeColor : g.awayColor} size={64} />
      <div>
        <div className="font-display text-lg font-bold italic leading-tight sm:text-2xl">{h ? g.homeName : g.awayName}</div>
        <div className="text-[12px] text-muted">{h ? g.homeRecord : g.awayRecord} · {h ? "Home" : "Away"}</div>
      </div>
    </div>
  );
}

function BoxScore({ g }: { g: GameView }) {
  const n = isSoccer(g.sport) ? 0 : Math.max(4, g.homeLines.length, g.awayLines.length);
  const head = Array.from({ length: n }, (_, i) => (i < 4 ? `Q${i + 1}` : i === 4 ? "OT" : `${i - 3}OT`));
  return (
    <div className="overflow-x-auto p-5">
      <table className="w-full min-w-[420px] text-[13px]">
        <thead>
          <tr className="text-[11px] font-bold uppercase tracking-wider text-dim">
            <th className="pb-2 text-left">Team</th>
            {head.map((h) => <th key={h} className="pb-2 text-center">{h}</th>)}
            <th className="pb-2 text-center">T</th>
          </tr>
        </thead>
        <tbody>
          {(["away", "home"] as const).map((s) => {
            const lines = s === "home" ? g.homeLines : g.awayLines;
            return (
              <tr key={s} className="border-t border-line">
                <td className="py-2.5">
                  <span className="flex items-center gap-2 font-semibold">
                    <TeamBadge abbr={s === "home" ? g.home : g.away} logo={s === "home" ? g.homeLogo : g.awayLogo} color={s === "home" ? g.homeColor : g.awayColor} size={18} />
                    {s === "home" ? g.home : g.away}
                  </span>
                </td>
                {head.map((_, i) => <td key={i} className="tabular text-center text-muted">{lines[i] ?? "–"}</td>)}
                <td className="tabular text-center font-bold">{s === "home" ? g.homeScore : g.awayScore}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-4 text-[12px] text-dim">Pregame line: {g.homeSpread === 0 ? (isSoccer(g.sport) ? "level" : "pick'em") : `${g.home} ${g.homeSpread > 0 ? "+" : ""}${g.homeSpread}${isSoccer(g.sport) ? " goals" : ""}`}. Display data from ESPN; settlement uses the on-chain ScoreFeed record.</p>
    </div>
  );
}

function Rules({ g }: { g: GameView }) {
  return (
    <div className="space-y-3 p-5 text-[14px] leading-relaxed text-muted">
      {isSoccer(g.sport) ? (
        <p>
          This market asks whether <b className="text-text">{g.homeName}</b> win in 90 minutes plus stoppage time. If they do, {g.home} shares pay $1.00. If the match is drawn or {g.awayName} win, <b className="text-text">{sideLabel(g, "away")}</b> shares pay $1.00. Extra time and penalties don&apos;t count.
        </p>
      ) : (
        <p>
          This market resolves to <b className="text-text">{g.homeName}</b> if they win the game, including overtime, and to <b className="text-text">{g.awayName}</b> otherwise{g.sport === "nfl" ? " (a tie counts as otherwise)" : ""}. Each winning share pays $1.00.
        </p>
      )}
      <p>
        The final score must be reported identically by two independent sources (ESPN and CBS Sports) before it is written to the Vantline ScoreFeed program. A 30-minute challenge window follows, during which an official correction can be posted. The market is settled after that window closes.
      </p>
      <p>No market is settled without a two-source final. If a game is postponed, its market stays unsettled until the game is completed and both sources report the result.</p>
      <p>Prices come from the pm-AMM: a pool built for outcomes that move like a random walk, with liquidity that tightens as the clock runs down.</p>
    </div>
  );
}

function ResolutionCards({ g, history }: { g: GameView; history: HistoryItem[] }) {
  const { cfg } = useCluster();
  const proof = getClusterConfig(cfg.scoreFeedCluster);
  const shields = history.filter((h) => h.shield);
  const cap = shields.reduce((s, h) => s + h.shield!.cap / 1e6, 0);
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <div className="card p-4">
        <div className="text-[11px] font-bold uppercase tracking-wider text-dim">Resolution source</div>
        <div className="mt-2 text-[14px] font-semibold">ScoreFeed program</div>
        <p className="mt-1 text-[12px] text-muted">Two-source quorum on the final, {g.onchain?.sources ? sourcesLabel(g.onchain.sources) : "ESPN + CBS"}.</p>
        {g.gamePda && <a href={proof.explorerAccount(g.gamePda)} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[12px] font-semibold text-[#c4b0ff] hover:underline">Game account {short(g.gamePda)} ↗</a>}
      </div>
      <div className="card p-4">
        <div className="text-[11px] font-bold uppercase tracking-wider text-dim">Market</div>
        <div className="mt-2 text-[14px] font-semibold">{g.market ? (g.market.resolved ? "Settled" : "Open on pm-AMM") : "Not open"}</div>
        <p className="mt-1 text-[12px] text-muted">{g.market ? `Liquidity ${usd(g.market.poolUsdc, 0)}` : (cfg.realMoney ? "No mainnet market yet." : `Opens ${opensText(g)}.`)}</p>
        {g.market && <a href={cfg.explorerAccount(g.market.address)} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[12px] font-semibold text-[#c4b0ff] hover:underline">Market {short(g.market.address)} ↗</a>}
      </div>
      <div className="card p-4">
        <div className="text-[11px] font-bold uppercase tracking-wider text-dim">LP shield</div>
        <div className="tabular mt-2 text-[22px] font-extrabold text-up">{usd(cap)}</div>
        <p className="mt-1 text-[12px] text-muted">Captured by the shield across {shields.length} score {shields.length === 1 ? "rebalance" : "rebalances"}.</p>
      </div>
    </div>
  );
}

function ShareCard({ g }: { g: GameView }) {
  const [copied, setCopied] = useState<string | null>(null);
  const origin = typeof window !== "undefined" ? location.origin : "";
  const copy = (k: string, v: string) => navigator.clipboard.writeText(v).then(() => (setCopied(k), setTimeout(() => setCopied(null), 1500)));
  const blink = `${origin}/api/actions/game/${g.gameId}`;
  const embed = `<iframe src="${origin}/embed/${g.gameId}" width="380" height="250" style="border:0;border-radius:16px"></iframe>`;
  return (
    <div className="card p-4">
      <div className="text-[11px] font-bold uppercase tracking-wider text-dim">Share this market</div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-[12px] font-semibold">
        <button onClick={() => copy("link", `${origin}/game/${g.gameId}`)} className="rounded-lg bg-panel-2 py-2 hover:bg-panel-3">{copied === "link" ? "Copied" : "Link"}</button>
        <button onClick={() => copy("blink", `https://dial.to/?action=solana-action:${encodeURIComponent(blink)}`)} className="rounded-lg bg-panel-2 py-2 hover:bg-panel-3">{copied === "blink" ? "Copied" : "Blink"}</button>
        <button onClick={() => copy("embed", embed)} className="rounded-lg bg-panel-2 py-2 hover:bg-panel-3">{copied === "embed" ? "Copied" : "Embed"}</button>
      </div>
    </div>
  );
}

function GameSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 pt-8 sm:px-6">
      <div className="skeleton h-56 rounded-2xl" />
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="skeleton h-80 rounded-2xl" />
        <div className="skeleton h-96 rounded-2xl" />
      </div>
    </div>
  );
}

