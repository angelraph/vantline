"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import type { GameView } from "@/lib/types";
import { pct, usd } from "@/lib/format";
import { LEAGUES, isSoccer } from "@vantline/model";
import { Flash, LiveBadge, Score, TeamBadge, homeProbBps, progress, sideLabel, sideName, statusText } from "./ui";

const cents = (bps: number) => `${Math.max(1, Math.min(99, Math.round(bps / 100)))}¢`;

/** Moneyline price button in the team's colour (Polymarket pattern). */
export function PriceButton({ g, side, compact }: { g: GameView; side: "home" | "away"; compact?: boolean }) {
  const p = homeProbBps(g);
  const bps = side === "home" ? p : 10_000 - p;
  const color = side === "home" ? g.homeColor : g.awayColor;
  const abbr = sideLabel(g, side);
  const disabled = !g.market || g.market.resolved;
  return (
    <Link
      href={`/game/${g.gameId}?side=${side}`}
      onClick={(e) => e.stopPropagation()}
      className={`group/btn relative flex items-center justify-between gap-2 overflow-hidden rounded-lg border px-3 ${compact ? "h-9" : "h-11"} text-[13px] font-bold transition hover:brightness-125 ${disabled ? "opacity-70" : ""}`}
      style={{ borderColor: `${color}66`, background: `${color}22` }}
    >
      <span className="absolute inset-y-0 left-0 opacity-30 transition-all" style={{ width: `${bps / 100}%`, background: color }} />
      <span className="relative truncate">{abbr}</span>
      <Flash value={bps} className="relative tabular px-1">{cents(bps)}</Flash>
    </Link>
  );
}

export function TeamLine({ g, side }: { g: GameView; side: "home" | "away" }) {
  const isHome = side === "home";
  const score = isHome ? g.homeScore : g.awayScore;
  const other = isHome ? g.awayScore : g.homeScore;
  const leading = g.status !== "scheduled" && score > other;
  return (
    <div className="flex items-center gap-2.5">
      <TeamBadge abbr={isHome ? g.home : g.away} logo={isHome ? g.homeLogo : g.awayLogo} color={isHome ? g.homeColor : g.awayColor} size={24} />
      <span className={`min-w-0 flex-1 truncate text-[14px] ${leading || g.status === "scheduled" ? "font-semibold text-text" : "text-muted"}`}>
        {isHome ? g.homeName : g.awayName}
        <span className="ml-1.5 text-[11px] font-normal text-dim">{isHome ? g.homeRecord : g.awayRecord}</span>
      </span>
      {g.status !== "scheduled" && <Score value={score} className={`w-8 text-right text-[15px] font-bold ${g.status === "live" ? (leading ? "text-live" : "text-text") : leading ? "text-text" : "text-muted"}`} />}
    </div>
  );
}

/** Clickable block that can contain links (avoids nested <a>). */
export function RowLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={(e) => !(e.target as HTMLElement).closest("a,button") && router.push(href)}
      onKeyDown={(e) => e.key === "Enter" && router.push(href)}
      className={`cursor-pointer ${className ?? ""}`}
    >
      {children}
    </div>
  );
}

export function MarketRow({ g }: { g: GameView }) {
  const p = homeProbBps(g);
  const fav = sideName(g, p >= 5000 ? "home" : "away");
  const favBps = Math.max(p, 10_000 - p);
  return (
    <RowLink href={`/game/${g.gameId}`} className="card card-hover group block p-4">
      <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-dim">
        <span>{LEAGUES[g.sport].label}</span>
        <span>·</span>
        {g.status === "live" ? <LiveBadge label={statusText(g)} /> : <span className={g.status === "final" ? "text-muted" : ""}>{statusText(g)}</span>}
        {g.broadcast && <span className="hidden sm:inline">· {g.broadcast}</span>}
        <span className="ml-auto flex items-center gap-1 normal-case tracking-normal">
          {g.market ? (
            <span className="rounded bg-brand/15 px-1.5 py-0.5 font-semibold text-[#c4b0ff]">{g.market.resolved ? "Settled" : "Market open"}</span>
          ) : (
            <span className="text-dim">{g.status === "scheduled" ? `Opens ${isSoccer(g.sport) || g.sport === "nfl" ? "a day before" : "90m before tip"}` : "No market"}</span>
          )}
        </span>
      </div>
      <div className="grid items-center gap-4 sm:grid-cols-[1fr_270px]">
        <div className="space-y-2">
          <TeamLine g={g} side="away" />
          <TeamLine g={g} side="home" />
          {g.status === "live" && (
            <div className="h-1 overflow-hidden rounded-full bg-panel-3">
              <div className="h-full rounded-full bg-brand-grad transition-all duration-700" style={{ width: `${progress(g) * 100}%` }} />
            </div>
          )}
        </div>
        <div className={`grid gap-2 ${isSoccer(g.sport) ? "grid-cols-[1.55fr_1fr]" : "grid-cols-2"}`}>
          <PriceButton g={g} side="away" />
          <PriceButton g={g} side="home" />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-[12px] text-dim">
        <span>
          <span className="font-semibold text-muted">{pct(favBps)}</span> {fav}
        </span>
        {g.market && <span>Liquidity {usd(g.market.poolUsdc, 0)}</span>}
        {g.onchain && <span>{g.onchain.seq} on-chain updates</span>}
        {g.lastPlay && g.status === "live" && <span className="hidden min-w-0 flex-1 truncate md:block">“{g.lastPlay}”</span>}
        <span className="ml-auto text-muted transition group-hover:translate-x-0.5 group-hover:text-text">→</span>
      </div>
    </RowLink>
  );
}

/** FanDuel-style live score card: colour bars, progress, last play. */
export function LiveTile({ g }: { g: GameView }) {
  const p = homeProbBps(g);
  return (
    <Link href={`/game/${g.gameId}`} className="card card-hover block w-[290px] shrink-0 overflow-hidden sm:w-[320px]">
      <div className="flex items-center justify-between px-4 pt-3 text-[11px] font-semibold text-dim">
        <span>{LEAGUES[g.sport].label}</span>
        {g.status === "live" ? <LiveBadge label={statusText(g)} /> : <span>{statusText(g)}</span>}
      </div>
      <div className="space-y-1.5 px-4 py-3">
        {(["away", "home"] as const).map((s) => (
          <div key={s} className="flex items-center gap-2.5">
            <span className="h-6 w-1 rounded-full" style={{ background: s === "home" ? g.homeColor : g.awayColor }} />
            <TeamBadge abbr={s === "home" ? g.home : g.away} logo={s === "home" ? g.homeLogo : g.awayLogo} color={s === "home" ? g.homeColor : g.awayColor} size={22} />
            <span className="flex-1 truncate text-[14px] font-semibold">{s === "home" ? g.homeName : g.awayName}</span>
            {g.status !== "scheduled" && <Score value={s === "home" ? g.homeScore : g.awayScore} className="text-[17px] font-bold" />}
            <span className="tabular w-11 text-right text-[12px] font-bold text-muted">{pct(s === "home" ? p : 10_000 - p)}</span>
          </div>
        ))}
      </div>
      <div className="px-4 pb-3">
        <div className="relative h-1 rounded-full bg-panel-3">
          <div className="absolute inset-y-0 left-0 rounded-full bg-brand-grad" style={{ width: `${progress(g) * 100}%` }} />
        </div>
        <p className="mt-2 h-4 truncate text-[12px] text-muted">{g.lastPlay ?? (g.status === "scheduled" ? (g.venue ?? "Starting soon") : g.detail)}</p>
      </div>
    </Link>
  );
}
