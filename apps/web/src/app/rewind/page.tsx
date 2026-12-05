"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { REWIND, replayGame, rewindClock, rewindCommitText, unpackEvents } from "@vantline/model";
import { getClusterConfig } from "@vantline/config";
import type { RewindResult, RewindRound, RewindView } from "@/lib/server/rewind";
import type { GameView } from "@/lib/types";
import { useCluster } from "@/lib/cluster";
import { useTrader } from "@/lib/trading";
import { TradePanel } from "@/components/TradePanel";
import { ArenaPanel } from "@/components/ArenaPanel";
import { CountUp, Score, TeamBadge } from "@/components/ui";
import { pct, short, usd } from "@/lib/format";

const cfg = getClusterConfig("devnet");
const MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const HOME = "#8b5cf6";
const AWAY = "#f59e0b";
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const logo = (t: string) => `https://a.espncdn.com/i/teamlogos/nba/500/${t.toLowerCase()}.png`;
const niceDate = (d: string) => new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

type Phase = "idle" | "lobby" | "live" | "settling" | "done";

export default function RewindPage() {
  const { cluster, setCluster } = useCluster();
  const [view, setView] = useState<RewindView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const offset = useRef(0);
  const [now, setNow] = useState(() => Date.now() / 1000);
  const round = view?.round ?? null;

  const phase: Phase = !round ? "idle" : round.final ? "done" : now < round.playStart ? "lobby" : now < round.endTs ? "live" : now < round.endTs + 180 ? "settling" : "idle";
  const active = phase === "lobby" || phase === "live" || phase === "settling";

  const reload = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    let stop = false;
    let newest = 0;
    const run = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch("/api/rewind", { cache: "no-store" });
        const j = await r.json();
        if (stop) return;
        if (!r.ok) throw new Error(j.error);
        if (j.now < newest) return;
        newest = j.now;
        offset.current = j.now - Date.now() / 1000;
        setView(j);
        setError(null);
      } catch (e: any) {
        if (!stop) setError(e.message || "Rewind is not answering right now");
      }
    };
    reload.current = run;
    void run();
    const id = setInterval(run, active ? 2000 : 4000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [active]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000 + offset.current), 250);
    return () => clearInterval(id);
  }, []);

  const last = round?.updates.at(-1);
  const score = round?.final ?? last ?? round?.start;
  const clock = round ? (round.final ? 0 : rewindClock(now, round.playStart)) : REWIND.gameSecs;
  // A market that has just opened reads 0 until the keeper funds its pool; show the opening line until then.
  const unfunded = round && !round.market.resolved && !round.market.poolUsdc;
  const priceBps = round ? (unfunded ? last?.fairBps ?? round.start.fairBps : round.market.priceBps) : 5000;

  const g: GameView | null = round && score ? {
    gameId: `rewind-${round.id}`, sport: "nba",
    home: round.final?.home ?? "HOME", away: round.final?.away ?? "AWAY", homeName: round.final?.home ?? "Home team", awayName: round.final?.away ?? "Away team",
    homeLogo: round.final && logo(round.final.home), awayLogo: round.final && logo(round.final.away),
    startTs: round.openTs, status: round.market.resolved ? "final" : "live", period: 4, clock: mmss(clock), clockSecs: clock,
    homeScore: score.h, awayScore: score.a, homeSpread: 0, fairBps: last?.fairBps ?? round.start.fairBps, homeColor: HOME, awayColor: AWAY,
    homeLines: [], awayLines: [], market: { ...round.market, priceBps },
  } : null;

  if (cluster === "mainnet") {
    return (
      <Shell>
        <div className="card p-8 text-center">
          <p className="text-[18px] font-bold">Rewind runs on devnet only.</p>
          <p className="mx-auto mt-2 max-w-md text-[14px] text-muted">The games already happened and our keeper knows how they end, so Rewind will only ever use test money.</p>
          <button onClick={() => setCluster("devnet")} className="mt-5 rounded-xl bg-brand-grad px-6 py-3 font-bold text-white">Switch to devnet</button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      {error && !view && <p className="mb-4 rounded-xl bg-down/10 px-4 py-3 text-[13px] text-down">{error}. Trying again.</p>}
      {!view && !error && <div className="skeleton h-64 rounded-2xl" />}
      {view && !active && <StartCard roundId={round?.id ?? 0} onAsked={() => void reload.current()} again={phase === "done"} />}
      {round && g && score && phase !== "idle" && (
        <div className="mt-5 grid items-start gap-5 lg:grid-cols-[1fr_360px] lg:grid-rows-[auto_1fr]">
          <div className="min-w-0 space-y-5">
            <Board round={round} g={g} score={score} clock={clock} phase={phase} now={now} priceBps={priceBps} />
            {round.final && <Reveal round={round} />}
          </div>
          <div className="space-y-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <TradePanel key={round.id} g={g} slippageBps={500} pollMs={4000} onTraded={() => void reload.current()} />
            {round.arena && <ArenaPanel key={`arena-${round.id}`} round={round} now={now} onTraded={() => void reload.current()} />}
            {round.market.resolved && <MyResult market={round.market.address} />}
            <Leaders board={view!.board} />
          </div>
          <div className="min-w-0 space-y-5">
            <PriceChart round={round} now={now} priceBps={priceBps} />
            <BeatTheShield round={round} />
            <Feed round={round} />
          </div>
        </div>
      )}
      {view && phase === "idle" && <div className="mt-5"><Leaders board={view.board} /></div>}
      <HowItPlays />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-7xl px-4 pb-10 pt-8 sm:px-6">
      <div className="flex flex-wrap items-center gap-2 text-[12px] font-bold uppercase tracking-[0.18em] text-brand">
        Rewind <span className="rounded-full bg-panel-2 px-2.5 py-1 text-[11px] normal-case tracking-normal text-muted">Devnet · test money</span>
      </div>
      <h1 className="mt-2 font-display text-3xl font-extrabold italic tracking-tight sm:text-5xl">A real finish. <span className="text-gradient">Five minutes.</span></h1>
      <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted sm:text-[16px]">The last eight minutes of a real NBA game, teams hidden, played back as a live market on Solana. Buy a side, cash out, and see who it was at the end.</p>
      <div className="mt-6">{children}</div>
    </div>
  );
}

function StartCard({ roundId, onAsked, again }: { roundId: number; onAsked: () => void; again: boolean }) {
  const t = useTrader();
  const [asked, setAsked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const waiting = asked === roundId && !msg;

  useEffect(() => {
    if (!waiting) return;
    const poll = setInterval(onAsked, 1500);
    const give = setTimeout(() => setMsg("No round opened. The replay engine may be restarting or out of rounds for today. Try again in a few minutes."), 40_000);
    return () => {
      clearInterval(poll);
      clearTimeout(give);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  async function start() {
    if (!t.client || !t.publicKey) return;
    setBusy(true);
    setMsg(null);
    try {
      await t.client.sendIxs([
        SystemProgram.transfer({ fromPubkey: t.publicKey, toPubkey: new PublicKey(cfg.rewindWallet!), lamports: REWIND.requestLamports }),
        new TransactionInstruction({ programId: MEMO, keys: [], data: Buffer.from(REWIND.requestMemo, "utf8") }),
      ]);
      setAsked(roundId);
    } catch (e: any) {
      setMsg(`The request didn't go through: ${String(e?.message ?? e).split("\n")[0].slice(0, 120)}`);
    } finally {
      setBusy(false);
    }
  }
  const ready = t.status === "ready";
  return (
    <div className="relative overflow-hidden rounded-3xl border border-line-2 bg-panel p-6 sm:p-9">
      <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-[radial-gradient(closest-side,rgba(200,76,240,.28),transparent)]" />
      <h2 className="relative text-[20px] font-bold sm:text-[24px]">{again ? "Another one?" : "Start a round"}</h2>
      <p className="relative mt-1.5 max-w-xl text-[14px] leading-relaxed text-muted">Your wallet asks for a round on-chain and a fresh market opens in a few seconds. Anyone on this page plays the same round.</p>
      <button disabled={!ready || busy || waiting} onClick={start} className="relative mt-5 rounded-xl bg-brand-grad px-7 py-3.5 text-[15px] font-bold text-white shadow-lg shadow-brand/30 transition hover:brightness-110 disabled:opacity-60">
        {waiting ? "Opening the market…" : busy ? "Sending request…" : ready ? "Start a round" : t.status === "disconnected" ? "Connect a wallet to play" : t.status === "error" ? "Test wallet not funded yet" : "Setting up your test wallet…"}
      </button>
      {t.kind === "burner" && t.status === "error" && <button onClick={t.retryFunding} className="relative ml-3 text-[13px] font-semibold text-[#c4b0ff] underline">Try funding again</button>}
      {msg && <p className="relative mt-3 text-[13px] text-warn">{msg}</p>}
    </div>
  );
}

function Board({ round, g, score, clock, phase, now, priceBps }: { round: RewindRound; g: GameView; score: { h: number; a: number }; clock: number; phase: Phase; now: number; priceBps: number }) {
  const label = phase === "lobby" ? `Clock starts in ${Math.max(0, Math.ceil(round.playStart - now))}s` : phase === "live" ? (clock > 0 ? `Q4 ${mmss(clock)}` : "Game over, market closing") : phase === "settling" ? "Settling on Solana" : "Final";
  const ref = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setAway(!e.isIntersecting && e.boundingClientRect.top < 0));
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="card overflow-hidden">
      {away && phase !== "done" && (
        <div className="fixed inset-x-0 top-16 z-30 flex items-center justify-between border-b border-line-2 bg-panel px-4 py-2 text-[13px] font-bold lg:hidden">
          <span style={{ color: AWAY }}>Away {Math.round((10_000 - priceBps) / 100)}¢</span>
          <span className="tabular">{score.a} - {score.h} <span className="ml-1.5 text-[12px] text-live">{phase === "live" && clock > 0 ? mmss(clock) : label}</span></span>
          <span style={{ color: HOME }}>Home {Math.round(priceBps / 100)}¢</span>
        </div>
      )}
      <div className="flex items-center justify-between border-b border-line px-5 py-3 text-[12px] font-bold">
        <span className={phase === "live" ? "text-live" : "text-muted"}>{label}</span>
        <span className="text-dim">Round {round.id}{phase === "live" && ` · closes in ${mmss(Math.max(0, round.endTs - now))}`}</span>
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-6 sm:gap-6 sm:px-8">
        {(["away", "home"] as const).map((s) => (
          <div key={s} className={`flex flex-col items-center gap-2 text-center ${s === "home" ? "order-3" : ""}`}>
            {round.final ? <TeamBadge abbr={s === "home" ? g.home : g.away} logo={s === "home" ? g.homeLogo : g.awayLogo} color={s === "home" ? HOME : AWAY} size={56} />
              : <span className="flex h-14 w-14 items-center justify-center rounded-full font-display text-2xl font-extrabold" style={{ background: `${s === "home" ? HOME : AWAY}33`, color: s === "home" ? HOME : AWAY }}>?</span>}
            <span className="text-[13px] font-bold sm:text-[14px]">{s === "home" ? g.homeName : g.awayName}</span>
            <span className="tabular text-[20px] font-extrabold" style={{ color: s === "home" ? HOME : AWAY }}>{Math.round((s === "home" ? priceBps : 10_000 - priceBps) / 100)}¢</span>
          </div>
        ))}
        <div className="order-2 whitespace-nowrap font-display text-4xl font-extrabold italic sm:text-7xl"><Score value={score.a} /><span className="mx-2 text-dim">-</span><Score value={score.h} /></div>
      </div>
      <div className="h-1 bg-panel-2"><div className="h-full bg-brand-grad transition-[width] duration-300" style={{ width: `${(1 - clock / REWIND.gameSecs) * 100}%` }} /></div>
    </div>
  );
}

function PriceChart({ round, now, priceBps }: { round: RewindRound; now: number; priceBps: number }) {
  const W = 720, H = 200;
  const pts = [{ c: REWIND.gameSecs as number, y: round.start.fairBps }, ...round.updates.map((u) => ({ c: u.c, y: u.shield?.pa ?? u.fairBps }))];
  if (!round.final) pts.push({ c: Math.min(pts.at(-1)!.c, rewindClock(now, round.playStart)), y: priceBps });
  const x = (c: number) => ((REWIND.gameSecs - c) / REWIND.gameSecs) * W;
  const y = (b: number) => 8 + (H - 16) * (1 - b / 10_000);
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex justify-between text-[13px] font-semibold"><span>Home team price</span><span className="tabular text-muted">{pct(priceBps)}</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-3 h-40 w-full sm:h-48" role="img" aria-label="Home team price over the round">
        {[2500, 5000, 7500].map((b) => <line key={b} x1={0} x2={W} y1={y(b)} y2={y(b)} stroke="var(--line)" strokeDasharray={b === 5000 ? "0" : "3 5"} />)}
        <path d={pts.map((p, i) => (i ? `H${x(p.c).toFixed(1)}V${y(p.y).toFixed(1)}` : `M${x(p.c)},${y(p.y).toFixed(1)}`)).join("")} fill="none" stroke={HOME} strokeWidth="2.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <div className="mt-1 flex justify-between text-[11px] font-semibold text-dim"><span>8:00 left</span><span>4:00</span><span>End</span></div>
    </div>
  );
}

/** What a fast trader could have taken from the same pool without the shield. Calculated, not traded. */
function BeatTheShield({ round }: { round: RewindRound }) {
  const r = useMemo(() => replayGame({
    depositUsdc: REWIND.liquidityUsdc, openTs: round.openTs, endTs: round.endTs, startPrice: round.start.fairBps / 1e4,
    updates: round.updates.map((u) => ({ ts: u.ts, fair: u.fairBps / 1e4 })),
  }), [round]);
  const moved = round.updates.filter((u) => u.shield);
  const last = moved.at(-1);
  const step = last && r.steps[round.updates.indexOf(last)];
  const kept = moved.reduce((s, u) => s + u.shield!.cap / 1e6, 0);
  return (
    <div className="card p-5">
      <h3 className="text-[16px] font-bold">Can you beat the shield?</h3>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">In most in-play pools the price is out of date for a moment after each basket, and fast traders take the difference. Here the score and the new price land in one transaction.</p>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-down/10 p-4">
          <div className="text-[12px] font-semibold text-muted">Without the shield (calculated)</div>
          <div className="mt-1 text-[24px] font-extrabold text-down"><CountUp to={r.lostToSnipers} prefix="$" decimals={2} /></div>
          <div className="mt-1 text-[12px] text-dim">lost to fast traders on a ${REWIND.liquidityUsdc} pool</div>
        </div>
        <div className="rounded-xl bg-up/10 p-4">
          <div className="text-[12px] font-semibold text-muted">With the shield (on-chain)</div>
          <div className="mt-1 text-[24px] font-extrabold text-up"><CountUp to={kept} prefix="$" decimals={2} /></div>
          <div className="mt-1 text-[12px] text-dim">captured in {moved.length} price {moved.length === 1 ? "move" : "moves"}</div>
        </div>
      </div>
      {last && step && (
        <p className="mt-3 text-[13px] text-muted">
          Latest: the shield moved the pool {pct(last.shield!.pb)} → {pct(last.shield!.pa)}. Left alone, that update was worth {usd(step.sniperProfit)} to whoever traded first.{" "}
          <a className="font-semibold text-[#c4b0ff] underline" href={cfg.explorerTx(last.sig)} target="_blank" rel="noreferrer">See the transaction</a>
        </p>
      )}
    </div>
  );
}

function Feed({ round }: { round: RewindRound }) {
  const rows = round.updates.map((u, i) => ({ ...u, prev: round.updates[i - 1] ?? { h: round.start.h, a: round.start.a } })).reverse();
  return (
    <div className="card overflow-hidden">
      <h3 className="border-b border-line px-5 py-3 text-[13px] text-muted">Every update is a Solana transaction</h3>
      {rows.length === 0 && <p className="px-5 py-6 text-[13px] text-muted">Updates appear here once the clock starts. You can already trade.</p>}
      <ul className="max-h-80 divide-y divide-line overflow-y-auto">
        {rows.map((u) => {
          const dh = u.h - u.prev.h, da = u.a - u.prev.a;
          return (
            <li key={u.sig} className="toast-in flex items-center gap-3 px-5 py-2.5 text-[13px]">
              <span className="tabular w-10 text-muted">{mmss(u.c)}</span>
              <span className="min-w-0 flex-1">
                <b className="tabular">{u.a} - {u.h}</b>{" "}
                <span className="text-muted">{[da > 0 && `Away +${da}`, dh > 0 && `Home +${dh}`].filter(Boolean).join(", ") || "Clock"}</span>
                {u.shield && <span className="text-up"> · {pct(u.shield.pb)} → {pct(u.shield.pa)}</span>}
              </span>
              <a href={cfg.explorerTx(u.sig)} target="_blank" rel="noreferrer" className="text-[11px] text-muted hover:text-text">tx ↗</a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Reveal({ round }: { round: RewindRound }) {
  const f = round.final!;
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    (async () => {
      const text = rewindCommitText({ gameId: f.gameId, date: f.date, home: f.home, away: f.away, events: f.events, salt: f.salt });
      const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");
      const script = unpackEvents(f.events);
      const played = round.updates.every((u) => script.some((e) => e.h === u.h && e.a === u.a));
      const end = script.at(-1)!;
      setOk(hash === round.commit && played && end.h === f.h && end.a === f.a);
    })().catch(() => setOk(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.sig, round.updates.length]);
  return (
    <div className="card border-brand/40 p-5">
      <p className="text-[12px] font-bold uppercase tracking-[0.18em] text-brand">It was</p>
      <p className="mt-1 font-display text-2xl font-extrabold italic sm:text-3xl">{f.away} {f.a} - {f.h} {f.home}</p>
      <p className="mt-1 text-[14px] text-muted">{niceDate(f.date)} · <a className="font-semibold text-[#c4b0ff] hover:underline" href={`https://www.espn.com/nba/game/_/gameId/${f.gameId}`} target="_blank" rel="noreferrer">Box score on ESPN</a></p>
      <p className={`mt-3 text-[13px] ${ok === false ? "text-down" : "text-muted"}`}>
        {ok === null ? "Checking the game against the hash published before trading…" : ok ? <span className="text-up">✓ Checked in your browser: this game matches the hash published before trading opened.</span> : "This game does not match the hash published before trading."}{" "}
        <a className="underline" href={cfg.explorerTx(round.openSig)} target="_blank" rel="noreferrer">Hash</a> · <a className="underline" href={cfg.explorerTx(f.sig)} target="_blank" rel="noreferrer">Game data</a>
      </p>
    </div>
  );
}

function MyResult({ market }: { market: string }) {
  const t = useTrader();
  const wallet = t.publicKey?.toBase58();
  const [r, setR] = useState<RewindResult | null>(null);
  useEffect(() => {
    if (!wallet) return;
    let stop = false;
    setR(null);
    const load = async (left: number) => {
      const res = await fetch(`/api/rewind/result?market=${market}&wallet=${wallet}`).catch(() => null);
      if (stop) return;
      if (res?.ok) setR(await res.json());
      else if (left > 0) setTimeout(() => load(left - 1), 4000);
    };
    void load(5);
    return () => void (stop = true);
  }, [market, wallet]);
  if (!r || r.pnlUsdc === null || !wallet) return null;
  const up = r.pnlUsdc >= 0;
  const url = `${window.location.origin}/rewind/r/${market}/${wallet}`;
  const text = `${up ? "Made" : "Lost"} ${usd(Math.abs(r.pnlUsdc))} of test money trading a hidden NBA finish on Vantline. Five minutes, live on Solana.`;
  return (
    <div className="card p-5 text-center">
      <p className="text-[13px] font-semibold text-muted">Your round</p>
      <p className={`mt-1 font-display text-4xl font-extrabold italic ${up ? "text-up" : "text-down"}`}>{up ? "+" : "-"}{usd(Math.abs(r.pnlUsdc))}</p>
      <p className="mt-1 text-[12px] text-dim">{r.trades} {r.trades === 1 ? "trade" : "trades"}, test money, counting shares you can still claim</p>
      <a href={`https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`} target="_blank" rel="noreferrer" className="mt-4 block rounded-xl border border-line-2 py-3 text-[14px] font-bold hover:border-brand/60">Share on X</a>
      <Link href={`/rewind/r/${market}/${wallet}`} className="mt-2 block text-[12px] text-muted underline">See your card</Link>
    </div>
  );
}

function Leaders({ board }: { board: RewindView["board"] }) {
  const me = useTrader().publicKey?.toBase58();
  return (
    <div className="card overflow-hidden">
      <div className="flex justify-between border-b border-line px-5 py-3 text-[13px]"><b>Leaderboard</b>{board.players > 0 && <span className="text-muted">{board.players} {board.players === 1 ? "wallet" : "wallets"}</span>}</div>
      {board.top.length === 0 ? <p className="px-5 py-5 text-[13px] text-muted">No results yet. The first player to finish a round leads.</p> : (
        <ol className="divide-y divide-line">
          {board.top.map((p, i) => (
            <li key={p.wallet} className={`flex items-center gap-3 px-5 py-2.5 text-[13px] ${p.wallet === me ? "bg-brand/10" : ""}`}>
              <span className="w-4 text-dim">{i + 1}</span>
              <span className="flex-1 font-mono text-[12px]">{p.wallet === me ? "You" : short(p.wallet)}</span>
              <span className="text-[11px] text-dim">{p.rounds} {p.rounds === 1 ? "round" : "rounds"}</span>
              <span className={`tabular font-bold ${p.pnlUsdc >= 0 ? "text-up" : "text-down"}`}>{p.pnlUsdc >= 0 ? "+" : "-"}{usd(Math.abs(p.pnlUsdc))}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function HowItPlays() {
  const items = [
    ["Hidden, but fixed in advance", "Before trading opens, the keeper publishes a hash of the whole game. At the end it publishes the game, and your browser checks that they match."],
    ["A real market", "You trade a pm-AMM pool on Solana devnet, the same program our live games use. Winning shares pay $1 each when the round settles."],
    ["Test money, for good", "The game already happened, so our keeper knows the result. That is fine for practice and never fine for real money, so Rewind will stay on devnet."],
  ];
  return (
    <div className="mt-10 grid gap-4 md:grid-cols-3">
      {items.map(([h, b]) => <div key={h} className="card p-5"><h3 className="text-[15px] font-bold">{h}</h3><p className="mt-1.5 text-[13px] leading-relaxed text-muted">{b}</p></div>)}
    </div>
  );
}
