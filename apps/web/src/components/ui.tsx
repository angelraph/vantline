"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SPORTS, isSoccer } from "@vantline/model";
import type { GameView } from "@/lib/types";

export function LiveDot({ className = "" }: { className?: string }) {
  return (
    <span className={`relative inline-flex h-2 w-2 ${className}`}>
      <span className="live-ping relative inline-flex h-2 w-2 rounded-full bg-live" />
    </span>
  );
}

export function LiveBadge({ label = "LIVE" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-live/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-live">
      <LiveDot /> {label}
    </span>
  );
}

export function TeamBadge({ abbr, logo, color, size = 28 }: { abbr: string; logo?: string; color?: string; size?: number }) {
  const [failed, setFailed] = useState<string[]>([]);
  // A few clubs have no dark-background crest: fall back to the normal one, then to the letters.
  const src = [logo, logo?.replace("/500-dark/", "/500/")].find((u) => u && !failed.includes(u));
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={abbr} width={size} height={size} onError={() => setFailed((f) => [...f, src])} className="shrink-0 object-contain" style={{ width: size, height: size }} />;
  }
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
      style={{ width: size, height: size, background: color ?? "var(--panel-3)" }}
    >
      {abbr.slice(0, 3)}
    </span>
  );
}

/** A number that flashes green/red when it moves. */
export function Flash({ value, children, className = "" }: { value: number; children: ReactNode; className?: string }) {
  const prev = useRef(value);
  const [cls, setCls] = useState("");
  useEffect(() => {
    if (value !== prev.current) {
      setCls(value > prev.current ? "flash-up" : "flash-down");
      prev.current = value;
      const t = setTimeout(() => setCls(""), 1200);
      return () => clearTimeout(t);
    }
  }, [value]);
  return <span className={`rounded ${cls} ${className}`}>{children}</span>;
}

/** Score digit that pops when it changes. */
export function Score({ value, className = "" }: { value: number; className?: string }) {
  const prev = useRef(value);
  const [k, setK] = useState(0);
  useEffect(() => {
    if (value !== prev.current) {
      prev.current = value;
      setK((x) => x + 1);
    }
  }, [value]);
  return (
    <span key={k} className={`tabular ${k ? "score-pop" : ""} ${className}`}>
      {value}
    </span>
  );
}

export function Reveal({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setIn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setIn(true), io.disconnect()), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`reveal ${inView ? "in" : ""} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/** Counts up from 0 when scrolled into view. */
export function CountUp({ to, decimals = 0, prefix = "", suffix = "" }: { to: number; decimals?: number; prefix?: string; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [v, setV] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / 1400);
        setV(to * (1 - Math.pow(1 - p, 3)));
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
    io.observe(el);
    return () => (io.disconnect(), cancelAnimationFrame(raf));
  }, [to]);
  return (
    <span ref={ref} className="tabular">
      {prefix}
      {v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      {suffix}
    </span>
  );
}

export function Chip({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition ${
        active ? "border-brand/60 bg-brand/15 text-text" : "border-line bg-panel text-muted hover:border-line-2 hover:text-text"
      }`}
    >
      {children}
    </button>
  );
}

export function Pills<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
      {options.map((o) => (
        <button
          key={o.v}
          onClick={() => onChange(o.v)}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-bold uppercase tracking-wide transition ${
            value === o.v ? (o.v === "live" ? "bg-live text-white" : "bg-text text-bg") : "bg-panel-2 text-muted hover:text-text"
          }`}
        >
          {o.label}
          {o.count !== undefined && <span className="ml-1 opacity-70">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function periodName(g: Pick<GameView, "sport" | "period">) {
  const p = g.period;
  if (!p) return "";
  if (isSoccer(g.sport)) return p === 1 ? "1st half" : p === 2 ? "2nd half" : "Extra time";
  if (p <= 4) return `Q${p}`;
  return p === 5 ? "OT" : `${p - 4}OT`;
}

/** "Q3 4:12", or the minute for soccer ("67'"). secsLeft counts down within the period. */
export function clockText(sport: GameView["sport"], period = 0, secsLeft = 0) {
  if (!period) return "";
  if (isSoccer(sport)) return `${Math.min(45 * period, Math.floor((45 * 60 * period - secsLeft) / 60) + 1)}'`;
  const s = Math.floor(secsLeft);
  return `${periodName({ sport, period })} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** What buying a side means. Soccer markets ask "does the home team win?", so a draw goes with the away side. */
export function sideLabel(g: Pick<GameView, "sport" | "home" | "away">, side: "home" | "away") {
  return side === "home" ? g.home : isSoccer(g.sport) ? `${g.away} or draw` : g.away;
}
export function sideName(g: Pick<GameView, "sport" | "homeName" | "awayName">, side: "home" | "away") {
  return side === "home" ? g.homeName : isSoccer(g.sport) ? `${g.awayName} or draw` : g.awayName;
}

/** When a market for this game opens on devnet. */
export function opensText(g: Pick<GameView, "sport">) {
  return isSoccer(g.sport) || g.sport === "nfl" ? "about a day before kickoff" : "90 minutes before tip-off";
}

/** Short live status like "Q3 4:12", "Half", "Final", "7:30 PM". */
export function statusText(g: GameView) {
  if (g.status === "final") return isSoccer(g.sport) ? "FT" : g.period > 4 ? "Final/OT" : "Final";
  if (g.status === "cancelled") return "Postponed";
  if (g.status === "scheduled") {
    const d = new Date(g.startTs * 1000);
    const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const sameDay = d.toDateString() === new Date().toDateString();
    return sameDay ? time : `${d.toLocaleDateString([], { weekday: "short" })} ${time}`;
  }
  if (/half/i.test(g.clock)) return "Half";
  if (isSoccer(g.sport)) return g.clock;
  if (/end/i.test(g.clock)) return g.clock.replace(/ of /i, " ").replace(/End/i, "End");
  return clockText(g.sport, g.period, g.clockSecs);
}

/** Fraction of regulation elapsed, for progress bars. */
export function progress(g: GameView) {
  if (g.status === "final") return 1;
  if (g.status !== "live") return 0;
  const { periodSecs: per, periods } = SPORTS[g.sport];
  const p = Math.min(g.period, periods);
  return Math.min(1, ((p - 1) * per + (per - g.clockSecs)) / (periods * per));
}

/** Home win probability for display: live market price if open, else model fair value. Kept within 1-99%. */
export function homeProbBps(g: GameView) {
  if (g.status === "final") return g.homeScore > g.awayScore ? 10_000 : 0;
  const p = g.market && !g.market.resolved ? g.market.priceBps : g.fairBps;
  return Math.min(9900, Math.max(100, p));
}
