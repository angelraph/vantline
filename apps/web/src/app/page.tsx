"use client";
import Link from "next/link";
import { useGames, useStats } from "@/lib/useGames";
import { LandingDemo } from "@/components/LandingDemo";
import { LiveTile } from "@/components/MarketRow";
import { CountUp, LiveDot, Reveal, TeamBadge, homeProbBps, statusText } from "@/components/ui";
import type { GameView } from "@/lib/types";
import { pct } from "@/lib/format";

export default function Landing() {
  const { data } = useGames();
  const { data: stats } = useStats();
  const games = data?.games ?? [];
  const live = games.filter((g) => g.status === "live");
  const tiles = (live.length ? live : games).slice(0, 10);

  return (
    <div className="overflow-x-hidden">
      {/* ---------- hero ---------- */}
      <section className="relative">
        <div className="grid-bg pointer-events-none absolute inset-0" />
        <div className="glow pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[900px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(139,92,246,.35),transparent)]" />
        <div className="glow pointer-events-none absolute right-[-200px] top-40 h-[400px] w-[500px] rounded-full bg-[radial-gradient(closest-side,rgba(200,76,240,.22),transparent)]" style={{ animationDelay: "2s" }} />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-16 pt-12 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pb-24 lg:pt-20">
          <div className="min-w-0">
            <Link href="/scores" className="rise inline-flex items-center gap-2 rounded-full border border-line bg-panel/80 px-3 py-1.5 text-[12px] font-semibold text-muted hover:text-text">
              {live.length > 0 ? (<><LiveDot /> {live.length} {live.length === 1 ? "game" : "games"} live right now</>) : (<><span className="h-2 w-2 rounded-full bg-brand" /> In-play markets on Solana</>)}
              <span className="text-dim">→</span>
            </Link>
            <h1 className="rise mt-6 font-display text-[44px] font-extrabold italic leading-[0.98] tracking-tight sm:text-7xl" style={{ animationDelay: "80ms" }}>
              Every basket<br />moves <span className="text-gradient">the line.</span>
            </h1>
            <p className="rise mt-6 max-w-xl text-[17px] leading-relaxed text-muted" style={{ animationDelay: "160ms" }}>
              Vantline puts a live market on every game. The price follows the score in real time, you can buy either side or cash out at any second, and every score is written to Solana. Finals need two feeds to agree.
            </p>
            <div className="rise mt-8 flex flex-wrap gap-3" style={{ animationDelay: "240ms" }}>
              <Link href="/markets" className="rounded-xl bg-brand-grad px-6 py-3.5 text-[15px] font-bold text-white shadow-lg shadow-brand/30 transition hover:brightness-110">Open live markets</Link>
              <Link href="/how-it-works" className="rounded-xl border border-line-2 bg-panel/70 px-6 py-3.5 text-[15px] font-bold hover:border-brand/60">See how it works</Link>
            </div>
            <div className="rise mt-10 flex flex-wrap gap-x-8 gap-y-3 text-[13px]" style={{ animationDelay: "320ms" }}>
              <Stat k="Settles in" v="seconds" />
              <Stat k="Cash out" v="any time" />
              <Stat k="Setup" v="none on devnet" />
            </div>
          </div>
          <div className="rise relative min-w-0" style={{ animationDelay: "200ms" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/vantline-mark.png" alt="" className="float pointer-events-none absolute -right-6 -top-16 w-40 opacity-90 drop-shadow-[0_0_40px_rgba(139,92,246,.6)] sm:w-52" />
            <LandingDemo />
          </div>
        </div>
      </section>

      {/* ---------- ticker ---------- */}
      {games.length > 0 && <Ticker games={games} />}

      {/* ---------- live tiles ---------- */}
      <section className="mx-auto max-w-7xl px-4 pt-16 sm:px-6">
        <Reveal>
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[12px] font-bold uppercase tracking-[0.18em] text-brand">{live.length ? "Live now" : "On the slate"}</p>
              <h2 className="mt-2 font-display text-3xl font-bold italic tracking-tight sm:text-4xl">Real games, real scores.</h2>
            </div>
            <Link href="/markets" className="hidden text-[14px] font-semibold text-muted hover:text-text sm:block">All markets →</Link>
          </div>
        </Reveal>
        <div className="no-scrollbar -mx-4 mt-6 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
          {tiles.length ? tiles.map((g) => <LiveTile key={g.gameId} g={g} />) : Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-[168px] w-[300px] shrink-0 rounded-2xl" />)}
        </div>
      </section>

      {/* ---------- pillars ---------- */}
      <section className="mx-auto max-w-7xl px-4 pt-24 sm:px-6">
        <Reveal>
          <h2 className="max-w-3xl font-display text-3xl font-bold italic leading-tight tracking-tight sm:text-5xl">
            Built for the moment <span className="text-gradient">after the score.</span>
          </h2>
          <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-muted">That is when most in-play markets get it wrong: the price is stale, someone trades it, and the people providing liquidity pay for it. Vantline is designed around that second.</p>
        </Reveal>
        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {PILLARS.map((p, i) => (
            <Reveal key={p.title} delay={i * 120}>
              <div className="card card-hover group h-full p-6">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand/15 text-[#c4b0ff] transition group-hover:scale-110 group-hover:bg-brand/25">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={p.icon} /></svg>
                </div>
                <h3 className="mt-5 text-[18px] font-bold">{p.title}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-muted">{p.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ---------- flow ---------- */}
      <section className="mx-auto max-w-7xl px-4 pt-24 sm:px-6">
        <Reveal>
          <p className="text-[12px] font-bold uppercase tracking-[0.18em] text-brand">One transaction</p>
          <h2 className="mt-2 font-display text-3xl font-bold italic tracking-tight sm:text-4xl">From the rim to the chain in seconds.</h2>
        </Reveal>
        <div className="relative mt-10 grid gap-4 md:grid-cols-4">
          <div className="pointer-events-none absolute left-0 right-0 top-[34px] hidden h-px bg-gradient-to-r from-transparent via-brand/50 to-transparent md:block" />
          {FLOW.map((s, i) => (
            <Reveal key={s.title} delay={i * 140}>
              <div className="relative">
                <div className="relative z-10 flex h-[68px] w-[68px] items-center justify-center rounded-2xl border border-line-2 bg-panel font-display text-2xl font-extrabold italic text-gradient">{i + 1}</div>
                <h3 className="mt-4 text-[16px] font-bold">{s.title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{s.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ---------- stats band ---------- */}
      <section className="mx-auto max-w-7xl px-4 pt-24 sm:px-6">
        <Reveal>
          <div className="relative overflow-hidden rounded-3xl border border-line-2 bg-panel p-8 sm:p-12">
            <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-[radial-gradient(closest-side,rgba(200,76,240,.3),transparent)]" />
            <p className="text-[12px] font-bold uppercase tracking-[0.18em] text-brand">Read straight from Solana</p>
            <div className="mt-6 grid grid-cols-2 gap-8 md:grid-cols-4">
              <Big label="Games on-chain" v={stats?.gamesOnChain ?? 0} />
              <Big label="Verified score updates" v={stats?.scoreUpdates ?? 0} />
              <Big label="Shield rebalances" v={stats?.shieldRebalances ?? 0} />
              <Big label="Captured by the shield" v={stats?.lvrRecapturedUsdc ?? 0} prefix="$" decimals={0} />
            </div>
            <Link href="/stats" className="mt-8 inline-block text-[14px] font-semibold text-[#c4b0ff] hover:underline">Every number links to its transaction →</Link>
          </div>
        </Reveal>
      </section>

      {/* ---------- builders ---------- */}
      <section className="mx-auto grid max-w-7xl items-center gap-10 px-4 pt-24 sm:px-6 lg:grid-cols-2">
        <Reveal>
          <p className="text-[12px] font-bold uppercase tracking-[0.18em] text-brand">Embed anywhere</p>
          <h2 className="mt-2 font-display text-3xl font-bold italic tracking-tight sm:text-4xl">A live market in any wallet, feed or article.</h2>
          <p className="mt-4 text-[16px] leading-relaxed text-muted">Every game ships as a Solana Blink and a one-line widget. Wallets, sports sites and group chats can show the live price and let people trade without leaving the page. The score feed is an open program any app can read.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/developers" className="rounded-xl border border-line-2 bg-panel px-5 py-3 text-[14px] font-bold hover:border-brand/60">Developer docs</Link>
            <Link href="/liquidity" className="rounded-xl px-5 py-3 text-[14px] font-bold text-muted hover:text-text">Provide liquidity →</Link>
          </div>
        </Reveal>
        <Reveal delay={150}>
          <div className="rounded-2xl border border-line bg-bg-2 p-5 font-mono text-[12px] leading-relaxed text-muted">
            <div className="mb-3 flex gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-down/70" /><span className="h-2.5 w-2.5 rounded-full bg-warn/70" /><span className="h-2.5 w-2.5 rounded-full bg-up/70" /></div>
            <span className="text-dim">{"<!-- live market widget -->"}</span>
            <br />
            <span className="text-[#c4b0ff]">{"<iframe"}</span> src=<span className="text-up">&quot;https://vantline.vercel.app/embed/&lt;game&gt;&quot;</span>
            <br />
            {"  "}width=<span className="text-up">&quot;380&quot;</span> height=<span className="text-up">&quot;250&quot;</span><span className="text-[#c4b0ff]">{">"}</span><span className="text-[#c4b0ff]">{"</iframe>"}</span>
            <br />
            <br />
            <span className="text-dim"># Blink (Solana Action)</span>
            <br />
            GET <span className="text-up">/api/actions/game/&lt;game&gt;</span>
          </div>
        </Reveal>
      </section>

      {/* ---------- faq teaser ---------- */}
      <section className="mx-auto max-w-4xl px-4 pt-24 sm:px-6">
        <Reveal>
          <h2 className="text-center font-display text-3xl font-bold italic tracking-tight sm:text-4xl">Questions, answered.</h2>
        </Reveal>
        <div className="mt-8 space-y-3">
          {TEASER.map((q, i) => (
            <Reveal key={q.q} delay={i * 80}>
              <details className="card group p-5 open:border-line-2">
                <summary className="flex cursor-pointer list-none items-center justify-between text-[15px] font-semibold">
                  {q.q}
                  <span className="ml-4 text-[20px] text-muted transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-[14px] leading-relaxed text-muted">{q.a}</p>
              </details>
            </Reveal>
          ))}
        </div>
        <div className="mt-6 text-center">
          <Link href="/faq" className="text-[14px] font-semibold text-[#c4b0ff] hover:underline">Read the full FAQ →</Link>
        </div>
      </section>

      {/* ---------- final cta ---------- */}
      <section className="mx-auto max-w-7xl px-4 pt-24 sm:px-6">
        <Reveal>
          <div className="relative overflow-hidden rounded-3xl bg-brand-grad p-10 text-center sm:p-16">
            <div className="grid-bg absolute inset-0 opacity-40" />
            <h2 className="relative font-display text-3xl font-extrabold italic tracking-tight text-white sm:text-5xl">Tip-off is the start, not the deadline.</h2>
            <p className="relative mx-auto mt-4 max-w-xl text-[16px] text-white/80">Trade every swing of the game. On devnet you get a funded test wallet instantly, no sign-up.</p>
            <Link href="/markets" className="relative mt-8 inline-block rounded-xl bg-white px-7 py-3.5 text-[15px] font-bold text-[#3b1a8a] shadow-xl transition hover:scale-[1.03]">Start trading</Link>
          </div>
        </Reveal>
      </section>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <div className="text-dim">{k}</div>
      <div className="font-bold">{v}</div>
    </div>
  );
}

function Big({ label, v, prefix = "", decimals = 0 }: { label: string; v: number; prefix?: string; decimals?: number }) {
  return (
    <div>
      <div className="font-display text-4xl font-extrabold italic tracking-tight sm:text-5xl"><CountUp to={v} prefix={prefix} decimals={decimals} /></div>
      <div className="mt-1 text-[13px] text-muted">{label}</div>
    </div>
  );
}

function Ticker({ games }: { games: GameView[] }) {
  const row = [...games, ...games];
  return (
    <div className="border-y border-line bg-bg-2">
      <div className="marquee flex w-max gap-8 py-3">
        {row.map((g, i) => (
          <Link key={`${g.gameId}-${i}`} href={`/game/${g.gameId}`} className="flex shrink-0 items-center gap-2.5 text-[13px]">
            <span className={`text-[11px] font-bold ${g.status === "live" ? "text-live" : "text-dim"}`}>{statusText(g)}</span>
            <TeamBadge abbr={g.away} logo={g.awayLogo} color={g.awayColor} size={18} />
            <span className="font-semibold">{g.away}</span>
            {g.status !== "scheduled" && <span className="tabular font-bold">{g.awayScore}-{g.homeScore}</span>}
            <span className="font-semibold">{g.home}</span>
            <TeamBadge abbr={g.home} logo={g.homeLogo} color={g.homeColor} size={18} />
            <span className="tabular rounded bg-brand/15 px-1.5 py-0.5 text-[11px] font-bold text-[#c4b0ff]">{g.home} {pct(homeProbBps(g))}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

const PILLARS = [
  { title: "Cash out any second", icon: "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6", body: "There is always a price. Sell your position mid-game at the live value, lock in a swing, or ride it to the buzzer. No waiting for the final." },
  { title: "Scores you can audit", icon: "M9 12l2 2 4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z", body: "Two independent feeds must agree. Every update is written to an open Solana program with a sequence number, and finals carry a 30-minute challenge window." },
  { title: "Liquidity that isn't sniped", icon: "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z", body: "When a score lands, the pool is moved to the new fair price in the same transaction. The value a sniper would take goes to the people providing liquidity." },
];

const FLOW = [
  { title: "The ball goes in", body: "A basket, a free throw, a field goal. The clock and score change." },
  { title: "Two feeds agree", body: "The keeper reads ESPN and CBS Sports. Live updates need one, finals need both." },
  { title: "Score, price, proof", body: "One Solana transaction posts the score, moves the pool to fair value and logs the recapture." },
  { title: "You trade the fair price", body: "Buy, sell or cash out against a price that already reflects the score." },
];

const TEASER = [
  { q: "Do I need a wallet or money to try it?", a: "You don't need money. On devnet Vantline makes a test wallet in your browser and funds it with test USDC, so there is nothing to install. You can also connect your own Phantom or Solflare. Mainnet needs your own wallet and real USDC, and no markets are open there yet." },
  { q: "Where do the prices come from?", a: "From the pm-AMM, a pool designed by Paradigm for outcomes that move like a running score. Our model estimates the fair win probability from the score, the clock and the pregame line, and the pool is kept there after every score." },
  { q: "How is the winner decided?", a: "The final score has to match across two independent sources before it is written on-chain. After a 30-minute window for corrections, the market settles and winners claim $1 per share." },
];
