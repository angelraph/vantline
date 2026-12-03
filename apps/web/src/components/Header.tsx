"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { useCluster } from "@/lib/cluster";
import { useTrader } from "@/lib/trading";
import { useGames } from "@/lib/useGames";
import { LiveDot, TeamBadge, homeProbBps, statusText } from "./ui";
import { pct } from "@/lib/format";

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="Vantline home">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/vantline-mark.png" alt="" width={size * 1.68} height={size} style={{ height: size, width: "auto" }} />
      <span className="hidden font-display text-[19px] font-bold italic tracking-tight min-[400px]:inline">Vantline</span>
    </Link>
  );
}

export const NAV = [
  { href: "/markets", label: "Markets" },
  { href: "/rewind", label: "Rewind" },
  { href: "/scores", label: "Live scores" },
  { href: "/bets", label: "My bets" },
  { href: "/stats", label: "Stats" },
  { href: "/how-it-works", label: "How it works" },
];

export function ClusterSwitch() {
  const { cluster, setCluster } = useCluster();
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="relative">
      <div className="flex rounded-[10px] border border-line bg-panel p-0.5 text-[12px] font-semibold" role="radiogroup" aria-label="Network">
        {(["devnet", "mainnet"] as const).map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={cluster === c}
            onClick={() => (c === "mainnet" && cluster !== "mainnet" ? setConfirm(true) : setCluster(c))}
            className={`rounded-[8px] px-2 py-1.5 transition sm:px-3 ${cluster === c ? (c === "mainnet" ? "bg-warn/15 text-warn" : "bg-brand/20 text-[#c4b0ff]") : "text-muted hover:text-text"}`}
          >
            {c === "devnet" ? "Devnet" : "Mainnet"}
          </button>
        ))}
      </div>
      {confirm && (
        <div className="toast-in absolute right-0 top-11 z-50 w-72 rounded-xl border border-line bg-panel-2 p-4 text-[13px] shadow-2xl">
          <p className="font-semibold text-warn">Switch to mainnet?</p>
          <p className="mt-1 text-muted">Mainnet uses real USDC from your own wallet (Phantom or Solflare). Prediction markets may be restricted where you live.</p>
          <div className="mt-3 flex gap-2">
            <button className="rounded-lg bg-warn px-3 py-1.5 font-semibold text-black" onClick={() => { setCluster("mainnet"); setConfirm(false); }}>Use mainnet</button>
            <button className="rounded-lg border border-line px-3 py-1.5" onClick={() => setConfirm(false)}>Stay on devnet</button>
          </div>
        </div>
      )}
    </div>
  );
}

function WalletChip() {
  const t = useTrader();
  const { cfg } = useCluster();
  if (t.kind === "burner") {
    return (
      <div className="flex items-center gap-2">
        <Link href="/bets" className="flex items-center gap-2 rounded-[10px] border border-line bg-panel px-2.5 py-1.5 text-[12px] hover:border-line-2" title="Instant test wallet, funded automatically on devnet">
          <span className={`h-1.5 w-1.5 rounded-full ${t.status === "ready" ? "bg-up" : t.status === "error" ? "bg-down" : "bg-warn live-dot"}`} />
          <span className="hidden whitespace-nowrap text-muted 2xl:inline">Test wallet</span>
          <span className="tabular whitespace-nowrap font-semibold">{t.balances ? `$${t.balances.usdc.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : "funding…"}</span>
        </Link>
        <button onClick={() => t.setUseBurner(false)} className="hidden whitespace-nowrap rounded-[10px] border border-line px-2.5 py-1.5 text-[12px] text-muted hover:text-text xl:block">Use my wallet</button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      {t.kind === "wallet" && t.balances && <span className="tabular hidden text-[12px] font-semibold text-muted lg:inline">${t.balances.usdc.toFixed(2)}</span>}
      {!cfg.realMoney && !t.useBurner && (
        <button onClick={() => t.setUseBurner(true)} className="hidden rounded-[10px] border border-line px-2.5 py-1.5 text-[12px] text-muted hover:text-text sm:block">Test wallet</button>
      )}
      <WalletMultiButton />
    </div>
  );
}

function Search() {
  const { data } = useGames();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") {
        e.preventDefault();
        ref.current?.focus();
      }
      if (e.key === "Escape") ref.current?.blur();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    const games = data?.games ?? [];
    if (!s) return games.slice(0, 6);
    return games.filter((g) => [g.home, g.away, g.homeName, g.awayName, g.sport].some((x) => x.toLowerCase().includes(s))).slice(0, 8);
  }, [q, data]);
  return (
    <div className="relative hidden w-full max-w-[320px] xl:block">
      <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input
        ref={ref}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => e.key === "Enter" && results[0] && router.push(`/game/${results[0].gameId}`)}
        placeholder="Search teams and games"
        className="h-9 w-full rounded-full border border-line bg-panel pl-9 pr-9 text-[13px] outline-none placeholder:text-dim focus:border-brand/60"
      />
      <kbd className="absolute right-3 top-1/2 -translate-y-1/2 rounded border border-line px-1.5 text-[11px] text-dim">/</kbd>
      {open && (
        <div className="toast-in absolute left-0 right-0 top-11 z-50 overflow-hidden rounded-xl border border-line bg-panel-2 shadow-2xl">
          {results.length === 0 ? (
            <p className="px-4 py-3 text-[13px] text-muted">No games match “{q}”.</p>
          ) : (
            results.map((g) => (
              <Link key={g.gameId} href={`/game/${g.gameId}`} className="flex items-center gap-3 px-3 py-2.5 text-[13px] hover:bg-panel-3">
                <TeamBadge abbr={g.away} logo={g.awayLogo} color={g.awayColor} size={20} />
                <span className="min-w-0 flex-1 truncate font-medium">{g.awayName} @ {g.homeName}</span>
                <span className={`text-[11px] ${g.status === "live" ? "text-live" : "text-muted"}`}>{statusText(g)}</span>
                <span className="tabular w-10 text-right font-semibold">{pct(homeProbBps(g))}</span>
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function Header() {
  const path = usePathname() ?? "/";
  const { data } = useGames();
  const liveCount = (data?.games ?? []).filter((g) => g.status === "live").length;
  if (path.startsWith("/embed/")) return null;
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-bg/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-3 sm:gap-4 sm:px-6">
        <Logo />
        <Search />
        <nav className="hidden items-center gap-0.5 whitespace-nowrap lg:flex">
          {NAV.map((n) => {
            const active = path === n.href || (n.href !== "/" && path.startsWith(n.href));
            return (
              <Link key={n.href} href={n.href} className={`relative flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold transition ${active ? "text-text" : "text-muted hover:text-text"}`}>
                {n.href === "/scores" && liveCount > 0 && <LiveDot />}
                {n.label}
                {active && <span className="absolute inset-x-3 -bottom-[13px] h-[2px] rounded-full bg-brand-grad" />}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ClusterSwitch />
          <WalletChip />
        </div>
      </div>
    </header>
  );
}

const TABS = [
  { href: "/", label: "Home", icon: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  { href: "/markets", label: "Markets", icon: "M4 19V9m6 10V5m6 14v-7m4 7H2" },
  { href: "/scores", label: "Live", icon: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l3 2" },
  { href: "/bets", label: "My bets", icon: "M5 4h14v16l-3-2-2 2-2-2-2 2-2-2-3 2zM9 9h6m-6 4h4" },
  { href: "/more", label: "More", icon: "M4 6h16M4 12h16M4 18h16" },
];

export function MobileNav() {
  const path = usePathname() ?? "/";
  const { data } = useGames();
  const liveCount = (data?.games ?? []).filter((g) => g.status === "live").length;
  if (path.startsWith("/embed/")) return null;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
      <div className="grid grid-cols-5">
        {TABS.map((t) => {
          const active = t.href === "/" ? path === "/" : path.startsWith(t.href);
          return (
            <Link key={t.href} href={t.href} className={`relative flex flex-col items-center gap-1 py-2 text-[10px] font-semibold ${active ? "text-text" : "text-dim"}`}>
              {active && <span className="absolute inset-x-6 top-0 h-[2px] rounded-full bg-brand-grad" />}
              <span className="relative">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={active ? "url(#tabgrad)" : "currentColor"} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <defs><linearGradient id="tabgrad" x1="0" x2="1"><stop offset="0" stopColor="#8b5cf6" /><stop offset="1" stopColor="#c84cf0" /></linearGradient></defs>
                  <path d={t.icon} />
                </svg>
                {t.href === "/scores" && liveCount > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 rounded-full bg-live px-1 text-[9px] font-bold leading-[14px] text-white">{liveCount}</span>
                )}
              </span>
              {t.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
