"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useScores } from "@/lib/useGames";
import { ALL_SPORTS, LEAGUES, SPORTS, isSoccer, isSport, type Sport } from "@vantline/model";
import type { GameView } from "@/lib/types";
import { LiveDot, Pills, Score, TeamBadge, homeProbBps, statusText } from "@/components/ui";
import { pct } from "@/lib/format";

type Filter = "all" | "live" | "finished" | "scheduled";
type League = "all" | Sport;

/** YYYYMMDD in US Eastern time, offset by n days. */
function etDate(offset: number) {
  const d = new Date(Date.now() + offset * 86_400_000);
  const s = d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  return s.replaceAll("-", "");
}
function dateLabel(offset: number) {
  if (offset === 0) return "Today";
  if (offset === -1) return "Yesterday";
  if (offset === 1) return "Tomorrow";
  return new Date(Date.now() + offset * 86_400_000).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short", timeZone: "America/New_York" });
}

function useFavorites() {
  const [fav, setFav] = useState<string[]>([]);
  useEffect(() => setFav(JSON.parse(localStorage.getItem("vantline-fav") ?? "[]")), []);
  const toggle = (id: string) =>
    setFav((f) => {
      const n = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
      localStorage.setItem("vantline-fav", JSON.stringify(n));
      return n;
    });
  return { fav, toggle };
}

export default function Scores() {
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<Filter>("all");
  const [league, setLeague] = useState<League>("all");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const { fav, toggle } = useFavorites();
  useEffect(() => {
    const l = new URLSearchParams(location.search).get("league");
    if (l && isSport(l)) setLeague(l);
  }, []);
  const { data, error } = useScores(offset === 0 ? null : etDate(offset));
  const games = data?.games ?? [];

  const counts = useMemo(
    () => ({
      all: games.length,
      live: games.filter((g) => g.status === "live").length,
      finished: games.filter((g) => g.status === "final").length,
      scheduled: games.filter((g) => g.status === "scheduled").length,
    }),
    [games],
  );
  const shown = games.filter((g) => {
    if (league !== "all" && g.sport !== league) return false;
    if (filter === "live") return g.status === "live";
    if (filter === "finished") return g.status === "final";
    if (filter === "scheduled") return g.status === "scheduled";
    return true;
  });
  const favGames = shown.filter((g) => fav.includes(g.gameId));
  const leagues = ALL_SPORTS.map((s) => ({ s, items: shown.filter((g) => g.sport === s) })).filter((x) => x.items.length);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-6 sm:px-6">
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        {/* League sidebar */}
        <aside className="hidden lg:block">
          <div className="card sticky top-24 p-3">
            <h3 className="px-2 pb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-dim">Pinned leagues</h3>
            {([["all", "All leagues"], ...ALL_SPORTS.map((s) => [s, LEAGUES[s].label])] as [League, string][]).map(([v, l]) => {
              const n = v === "all" ? games.length : games.filter((g) => g.sport === v).length;
              const live = (v === "all" ? games : games.filter((g) => g.sport === v)).some((g) => g.status === "live");
              return (
                <button key={v} onClick={() => setLeague(v)} className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-[13px] font-semibold transition ${league === v ? "bg-brand/15 text-text" : "text-muted hover:bg-panel-2 hover:text-text"}`}>
                  <span className="w-4 text-center">{v === "nba" ? "🏀" : v === "nfl" ? "🏈" : v === "all" ? "★" : "⚽"}</span>
                  <span className="flex-1 text-left">{l}</span>
                  {live && <LiveDot />}
                  <span className="text-[11px] text-dim">{n}</span>
                </button>
              );
            })}
            <h3 className="mt-4 px-2 pb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-dim">My games</h3>
            {fav.length === 0 ? (
              <p className="px-2 text-[12px] text-dim">Tap the star on any game to pin it here.</p>
            ) : (
              <p className="px-2 text-[12px] text-muted">{fav.length} pinned</p>
            )}
          </div>
        </aside>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="font-display text-2xl font-bold italic tracking-tight sm:text-3xl">Live scores</h1>
            {/* date stepper */}
            <div className="flex items-center overflow-hidden rounded-xl border border-line bg-panel text-[13px] font-semibold">
              <button aria-label="Previous day" onClick={() => setOffset((o) => o - 1)} className="px-3 py-2 text-muted hover:bg-panel-2 hover:text-text">‹</button>
              <span className="min-w-[110px] border-x border-line px-3 py-2 text-center">{dateLabel(offset)}</span>
              <button aria-label="Next day" onClick={() => setOffset((o) => o + 1)} className="px-3 py-2 text-muted hover:bg-panel-2 hover:text-text">›</button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Pills
              value={filter}
              onChange={setFilter}
              options={[
                { v: "all", label: "All", count: counts.all },
                { v: "live", label: "Live", count: counts.live },
                { v: "finished", label: "Finished", count: counts.finished },
                { v: "scheduled", label: "Scheduled", count: counts.scheduled },
              ]}
            />
            <div className="no-scrollbar flex max-w-full gap-1.5 overflow-x-auto lg:hidden">
              {(["all", ...ALL_SPORTS] as League[]).map((v) => (
                <button key={v} onClick={() => setLeague(v)} className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold ${league === v ? "bg-brand/20 text-text" : "bg-panel-2 text-muted"}`}>{v === "all" ? "All" : LEAGUES[v].label}</button>
              ))}
            </div>
          </div>

          {error && <div className="mt-4 rounded-xl border border-down/30 bg-down/5 p-4 text-[13px] text-down">Couldn&apos;t load scores: {error}</div>}
          {!data && !error && <div className="mt-5 space-y-2">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton h-16 rounded-xl" />)}</div>}

          {favGames.length > 0 && (
            <LeagueBlock title="★ My games" items={favGames} fav={fav} toggle={toggle} collapsed={!!collapsed.fav} onCollapse={() => setCollapsed((c) => ({ ...c, fav: !c.fav }))} />
          )}
          {leagues.map(({ s, items }) => (
            <LeagueBlock
              key={s}
              title={`${LEAGUES[s].region} · ${LEAGUES[s].label}`}
              items={items}
              fav={fav}
              toggle={toggle}
              collapsed={!!collapsed[s]}
              onCollapse={() => setCollapsed((c) => ({ ...c, [s]: !c[s] }))}
            />
          ))}
          {data && shown.length === 0 && <div className="card mt-5 p-10 text-center text-[14px] text-muted">No games for this filter.</div>}
        </div>
      </div>
      <button onClick={() => scrollTo({ top: 0 })} className="fixed bottom-24 right-4 z-30 rounded-full border border-line bg-panel-2 px-3 py-2 text-[12px] font-bold shadow-xl lg:bottom-6">↑ Top</button>
    </div>
  );
}

function LeagueBlock({ title, items, fav, toggle, collapsed, onCollapse }: { title: string; items: GameView[]; fav: string[]; toggle: (id: string) => void; collapsed: boolean; onCollapse: () => void }) {
  // Soccer scoreboards carry no half-by-half scores.
  const periods = items[0] && isSoccer(items[0].sport) ? 0 : SPORTS.nba.periods;
  return (
    <section className="mt-5 overflow-hidden rounded-2xl border border-line">
      <button onClick={onCollapse} className="flex w-full items-center gap-3 bg-panel-2 px-4 py-2.5 text-left">
        <span className="text-[12px] font-bold uppercase tracking-[0.12em]">{title}</span>
        {items.some((g) => g.status === "live") && <LiveDot />}
        <span className="ml-auto text-[12px] text-dim">{items.length}</span>
        <span className={`text-muted transition ${collapsed ? "-rotate-90" : ""}`}>⌄</span>
      </button>
      {!collapsed && (
        <div className="divide-y divide-line bg-panel">
          {items.map((g) => (
            <ScoreRow key={g.gameId} g={g} periods={periods} starred={fav.includes(g.gameId)} onStar={() => toggle(g.gameId)} />
          ))}
        </div>
      )}
    </section>
  );
}

function ScoreRow({ g, periods, starred, onStar }: { g: GameView; periods: number; starred: boolean; onStar: () => void }) {
  const p = homeProbBps(g);
  const live = g.status === "live";
  const cols = Array.from({ length: Math.max(periods, g.homeLines.length) });
  return (
    <div className="group flex items-stretch hover:bg-panel-2">
      <button onClick={onStar} aria-label={starred ? "Unpin game" : "Pin game"} className={`px-3 text-[16px] ${starred ? "text-warn" : "text-dim hover:text-muted"}`}>
        {starred ? "★" : "☆"}
      </button>
      <Link href={`/game/${g.gameId}`} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pr-3">
        <div className={`w-[62px] shrink-0 text-[12px] font-semibold leading-tight ${live ? "text-live" : "text-dim"}`}>
          {live ? (
            <>
              <div>{statusText(g).split(" ")[0]}</div>
              <div className="tabular">{statusText(g).split(" ")[1] ?? ""}</div>
            </>
          ) : (
            statusText(g)
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          {(["away", "home"] as const).map((s) => {
            const sc = s === "home" ? g.homeScore : g.awayScore;
            const ot = s === "home" ? g.awayScore : g.homeScore;
            const lead = g.status !== "scheduled" && sc > ot;
            return (
              <div key={s} className="flex items-center gap-2">
                <TeamBadge abbr={s === "home" ? g.home : g.away} logo={s === "home" ? g.homeLogo : g.awayLogo} color={s === "home" ? g.homeColor : g.awayColor} size={18} />
                <span className={`truncate text-[14px] ${lead ? "font-bold" : g.status === "final" ? "text-muted" : "font-medium"}`}>{s === "home" ? g.homeName : g.awayName}</span>
              </div>
            );
          })}
        </div>
        <div className="hidden gap-0 sm:flex">
          {cols.map((_, i) => (
            <div key={i} className="w-8 space-y-1 text-center text-[12px] text-dim">
              <div className="tabular">{g.awayLines[i] ?? (g.status === "scheduled" ? "" : "–")}</div>
              <div className="tabular">{g.homeLines[i] ?? (g.status === "scheduled" ? "" : "–")}</div>
            </div>
          ))}
        </div>
        {g.status !== "scheduled" && (
          <div className="w-9 space-y-1 text-right text-[15px] font-bold">
            <div><Score value={g.awayScore} className={live ? "text-live" : ""} /></div>
            <div><Score value={g.homeScore} className={live ? "text-live" : ""} /></div>
          </div>
        )}
        <div className="w-[64px] shrink-0 text-right">
          {g.market ? (
            <span className="inline-block rounded-md bg-brand/15 px-1.5 py-1 text-[11px] font-bold text-[#c4b0ff]">{g.home} {pct(p)}</span>
          ) : (
            <span className="text-[11px] text-dim">{g.broadcast ?? ""}</span>
          )}
        </div>
      </Link>
    </div>
  );
}
