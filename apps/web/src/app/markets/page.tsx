"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useGames } from "@/lib/useGames";
import { useCluster } from "@/lib/cluster";
import { ALL_SPORTS, LEAGUES, isSoccer } from "@vantline/model";
import type { GameView } from "@/lib/types";
import { MarketRow, PriceButton, RowLink } from "@/components/MarketRow";
import { LiveBadge, Score, TeamBadge, homeProbBps, statusText } from "@/components/ui";
import { pct, usd } from "@/lib/format";

type Rail = "all" | "live" | "nba" | "nfl" | "soccer" | "soon" | "settled";
type Sort = "trending" | "liquidity" | "soon" | "competitive" | "newest";
type Status = "active" | "resolved" | "all";

const RAIL: { v: Rail; label: string; icon: string }[] = [
  { v: "live", label: "Live now", icon: "live" },
  { v: "all", label: "All", icon: "M4 6h16M4 12h16M4 18h16" },
  { v: "nba", label: "NBA", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-9 9h18M12 3v18M5.6 5.6c3 3 3 9.8 0 12.8m12.8-12.8c-3 3-3 9.8 0 12.8" },
  { v: "nfl", label: "NFL", icon: "M5 19c-1-6 2-13 14-14 1 6-2 13-14 14ZM9 15l6-6m-4 0 2 2m-4 0 2 2" },
  { v: "soccer", label: "Soccer", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 5.2 3.6 2.6-1.4 4.3H9.8l-1.4-4.3L12 8.2Zm0 0V3.2m3.6 7.6 4.9-1.6m-6.3 5.9 3 4.1m-7.4-4.1-3 4.1m1.6-8.4L3.5 9.2" },
  { v: "soon", label: "Starting soon", icon: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l3 2" },
  { v: "settled", label: "Settled", icon: "m5 12 4 4 10-10" },
];

export default function Markets() {
  const { data, error } = useGames();
  const { cfg } = useCluster();
  const [rail, setRail] = useState<Rail>("all");
  const [sort, setSort] = useState<Sort>("trending");
  const [status, setStatus] = useState<Status>("active");
  const games = data?.games ?? [];
  const liveCount = games.filter((g) => g.status === "live").length;

  const list = useMemo(() => {
    let l = games.filter((g) => {
      if (rail === "live") return g.status === "live";
      if (rail === "nba" || rail === "nfl") return g.sport === rail;
      if (rail === "soccer") return isSoccer(g.sport);
      if (rail === "soon") return g.status === "scheduled";
      if (rail === "settled") return g.status === "final";
      return true;
    });
    if (rail !== "settled") {
      if (status === "active") l = l.filter((g) => g.status === "live" || g.status === "scheduled");
      if (status === "resolved") l = l.filter((g) => g.status === "final");
    }
    const live = (g: GameView) => (g.status === "live" ? 0 : g.status === "scheduled" ? 1 : 2);
    const by: Record<Sort, (a: GameView, b: GameView) => number> = {
      trending: (a, b) => live(a) - live(b) || (b.onchain?.seq ?? 0) - (a.onchain?.seq ?? 0) || a.startTs - b.startTs,
      liquidity: (a, b) => (b.market?.poolUsdc ?? 0) - (a.market?.poolUsdc ?? 0),
      soon: (a, b) => live(a) - live(b) || a.startTs - b.startTs,
      competitive: (a, b) => Math.abs(homeProbBps(a) - 5000) - Math.abs(homeProbBps(b) - 5000),
      newest: (a, b) => b.startTs - a.startTs,
    };
    return [...l].sort(by[sort]);
  }, [games, rail, sort, status]);

  const featured = games.find((g) => g.status === "live" && g.market) ?? games.find((g) => g.market && g.status === "scheduled");
  const groups = ALL_SPORTS.map((s) => ({ s, items: list.filter((g) => g.sport === s) })).filter((x) => x.items.length);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-6 sm:px-6">
      {/* Popular rail */}
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold italic tracking-tight sm:text-3xl">Markets</h1>
        <Link href="/scores" className="text-[13px] font-semibold text-muted hover:text-text">All scores →</Link>
      </div>
      {!cfg.realMoney && data && liveCount === 0 && (
        <Link href="/rewind" className="mt-4 flex items-center justify-between gap-4 rounded-2xl border border-line-2 bg-panel px-5 py-4 hover:border-brand/60">
          <span className="text-[14px]"><b>Nothing live right now.</b> <span className="text-muted">Trade the finish of a real NBA game in five minutes.</span></span>
          <span className="shrink-0 rounded-xl bg-brand-grad px-4 py-2 text-[13px] font-bold text-white">Play Rewind</span>
        </Link>
      )}
      <div className="no-scrollbar -mx-4 mt-4 flex gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        {RAIL.map((r) => {
          const active = rail === r.v;
          return (
            <button key={r.v} onClick={() => setRail(r.v)} className="group flex w-[68px] shrink-0 flex-col items-center gap-1.5">
              <span className={`relative flex h-14 w-14 items-center justify-center rounded-full border-2 transition ${active ? "border-brand bg-brand/15 ring-glow" : "border-line bg-panel group-hover:border-line-2"}`}>
                {r.icon === "live" ? (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-live text-[12px] font-bold text-white">{liveCount}</span>
                ) : (
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={active ? "text-text" : "text-muted"}><path d={r.icon} /></svg>
                )}
              </span>
              <span className={`text-[11px] font-semibold ${active ? "text-text" : "text-muted"}`}>{r.label}</span>
            </button>
          );
        })}
      </div>

      {featured && <Featured g={featured} />}

      {cfg.realMoney && (
        <div className="mt-6 rounded-xl border border-warn/30 bg-warn/5 p-4 text-[13px] text-warn">
          Mainnet uses real USDC from your own wallet. {cfg.keeperLive ? "The score shield is active." : cfg.pools ? "Open or join a player pool on any game: everyone stakes their own USDC, the winning side splits the pot, and if the pool never starts every stake is refunded." : "Mainnet markets open only for featured games while the keeper is funded. Scores are proven on the Vantline ScoreFeed on devnet."}
        </div>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          {error && <div className="mb-4 rounded-xl border border-down/30 bg-down/5 p-4 text-[13px] text-down">Couldn&apos;t load games: {error}</div>}
          {!data && !error && (
            <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="skeleton h-40 rounded-2xl" />)}</div>
          )}
          {groups.map(({ s, items }) => (
            <section key={s} className="mb-8">
              <div className="mb-3 flex items-center gap-3 rounded-xl bg-panel-2 px-4 py-2.5">
                <span className="text-[12px] font-bold uppercase tracking-[0.14em]">{s === "nba" ? "Basketball" : s === "nfl" ? "Football" : LEAGUES[s].region} · {LEAGUES[s].label}</span>
                <span className="shrink-0 text-[12px] text-dim">{items.length} {items.length === 1 ? "game" : "games"}</span>
                {items.some((g) => g.status === "live") && <LiveBadge />}
                <Link href={`/scores?league=${s}`} className="ml-auto text-[12px] font-semibold text-muted hover:text-text">Scoreboard</Link>
              </div>
              <div className="space-y-3">
                {items.map((g) => <MarketRow key={g.gameId} g={g} />)}
              </div>
            </section>
          ))}
          {data && list.length === 0 && (
            <div className="card p-10 text-center">
              <p className="font-semibold">Nothing here right now.</p>
              <p className="mt-1 text-[14px] text-muted">Markets open 90 minutes before each NBA tip-off and about a day before NFL and soccer kickoffs. Try another filter or check the scoreboard.</p>
            </div>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <div className="card p-4">
            <h3 className="text-[12px] font-bold uppercase tracking-[0.14em] text-dim">Sort by</h3>
            <div className="mt-3 grid grid-cols-2 gap-1.5 lg:grid-cols-1">
              {([["trending", "Trending"], ["liquidity", "Liquidity"], ["soon", "Starting soon"], ["competitive", "Most competitive"], ["newest", "Newest"]] as [Sort, string][]).map(([v, l]) => (
                <button key={v} onClick={() => setSort(v)} className={`rounded-lg px-3 py-2 text-left text-[13px] font-semibold transition ${sort === v ? "bg-brand/15 text-text" : "text-muted hover:bg-panel-2 hover:text-text"}`}>{l}</button>
              ))}
            </div>
            <h3 className="mt-5 text-[12px] font-bold uppercase tracking-[0.14em] text-dim">Status</h3>
            <div className="mt-3 flex gap-1.5">
              {(["active", "resolved", "all"] as Status[]).map((v) => (
                <button key={v} onClick={() => setStatus(v)} className={`flex-1 rounded-lg px-2 py-2 text-[12px] font-semibold capitalize transition ${status === v ? "bg-text text-bg" : "bg-panel-2 text-muted hover:text-text"}`}>{v}</button>
              ))}
            </div>
          </div>
          <div className="card overflow-hidden">
            <div className="bg-brand-grad px-4 py-3 text-[13px] font-bold text-white">Why prices move</div>
            <p className="p-4 text-[13px] leading-relaxed text-muted">
              Every verified score is written to Solana, and the pool is moved to the new fair price in the same transaction. Snipers can&apos;t trade the old price, so the value stays with liquidity providers.
              <Link href="/how-it-works" className="mt-2 block font-semibold text-text hover:underline">How it works →</Link>
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Featured({ g }: { g: GameView }) {
  const p = homeProbBps(g);
  return (
    <RowLink href={`/game/${g.gameId}`} className="group relative mt-6 block overflow-hidden rounded-2xl border border-line-2">
      <div className="absolute inset-0" style={{ background: `linear-gradient(115deg, ${g.awayColor}55 0%, #110e1d 45%, #110e1d 55%, ${g.homeColor}55 100%)` }} />
      <div className="grid-bg absolute inset-0 opacity-60" />
      <div className="relative grid items-center gap-6 p-5 sm:grid-cols-[1fr_auto_1fr] sm:p-8">
        <div className="flex items-center gap-4">
          <TeamBadge abbr={g.away} logo={g.awayLogo} color={g.awayColor} size={56} />
          <div>
            <div className="text-[12px] font-semibold text-muted">{g.awayRecord ?? "Away"}</div>
            <div className="font-display text-xl font-bold italic sm:text-2xl">{g.awayName}</div>
            <div className="tabular text-[14px] font-bold text-muted">{pct(10_000 - p)} {isSoccer(g.sport) ? "win or draw" : "to win"}</div>
          </div>
        </div>
        <div className="text-center">
          <div className="mb-2 flex justify-center">{g.status === "live" ? <LiveBadge label={statusText(g)} /> : <span className="rounded-md bg-panel-3 px-2 py-0.5 text-[11px] font-bold text-muted">{statusText(g)}</span>}</div>
          {g.status !== "scheduled" ? (
            <div className="font-display text-5xl font-extrabold italic tracking-tight">
              <Score value={g.awayScore} /> <span className="text-dim">–</span> <Score value={g.homeScore} />
            </div>
          ) : (
            <div className="font-display text-3xl font-bold italic text-muted">VS</div>
          )}
          <div className="mt-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-dim">Featured market</div>
        </div>
        <div className="flex items-center justify-end gap-4 text-right">
          <div>
            <div className="text-[12px] font-semibold text-muted">{g.homeRecord ?? "Home"}</div>
            <div className="font-display text-xl font-bold italic sm:text-2xl">{g.homeName}</div>
            <div className="tabular text-[14px] font-bold text-muted">{pct(p)} to win</div>
          </div>
          <TeamBadge abbr={g.home} logo={g.homeLogo} color={g.homeColor} size={56} />
        </div>
      </div>
      <div className="relative grid grid-cols-2 gap-2 border-t border-line/60 bg-bg/40 p-4 sm:px-8">
        <PriceButton g={g} side="away" />
        <PriceButton g={g} side="home" />
      </div>
      {g.market && <div className="relative px-5 pb-3 text-[11px] text-dim sm:px-8">Liquidity {usd(g.market.poolUsdc, 0)} · {g.onchain?.seq ?? 0} verified score updates on-chain</div>}
    </RowLink>
  );
}
