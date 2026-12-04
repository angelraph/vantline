"use client";
import Link from "next/link";
import { isValidElement, useMemo, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { MAINNET_STATUS } from "@/lib/format";

type QA = { q: string; a: React.ReactNode };
const SECTIONS: { title: string; items: QA[] }[] = [
  {
    title: "Getting started",
    items: [
      { q: "What is Vantline?", a: "A place to trade live games. Every game gets a market where you buy the team you think will win. The price is the market's view of that team's chances, and it moves with every score until the final buzzer." },
      { q: "Do I need money or a wallet to try it?", a: "You don't need money. On devnet Vantline makes a test wallet in your browser and funds it with test USDC, which has no real value. There is nothing to install and no sign-up. Funding usually takes a few seconds; if the faucet is busy, try again. To use your own wallet on devnet, tap \"Use my wallet\" and connect Phantom or Solflare. Mainnet always needs your own wallet." },
      { q: "What's the difference between devnet and mainnet?", a: "Devnet is Solana's test network, where every market runs with test money. " + MAINNET_STATUS + " The switch is in the header, and mainnet always asks you to confirm before you change over." },
      { q: "Which sports are covered?", a: "The NBA, the NFL and soccer: the Premier League, La Liga, Serie A, the Bundesliga, Ligue 1 and the Champions League. NBA and NFL markets open automatically before each game. A soccer match gets one when both score sources list it and it has published odds." },
      { q: "What is Rewind?", a: <>The last eight minutes of a real NBA game, played back as a live market in five minutes, with the teams hidden until the end. You can start a round at any time on the <Link href="/rewind" className="font-semibold text-[#c4b0ff]">Rewind page</Link>. The game already happened and our keeper knows the result, so Rewind only ever uses test money.</> },
      { q: "Is there an app?", a: "The site works like an app on your phone. In Safari or Chrome, use \"Add to Home Screen\" to get a full-screen icon." },
    ],
  },
  {
    title: "Trading",
    items: [
      { q: "How do prices work?", a: "Prices run from 1¢ to 99¢. A team at 64¢ has about a 64% chance of winning by the market's estimate. If you buy at 64¢ and they win, each share pays $1.00, so you make 36¢ a share. If they lose, the share is worth nothing." },
      { q: "Can I cash out before the game ends?", a: "Yes, at any second while the market is open. Open the game, go to Cash out, and you'll see what your shares are worth right now. You can take profit after a run or cut a loss before it gets worse." },
      { q: "What are the fees?", a: "There's a 2% fee on trades between USDC and team shares, built into the price you're quoted. Half goes to the pm-AMM protocol and half to the market creator, which is Vantline's own liquidity. Swapping one team's shares for the other's is free, and so is claiming winnings." },
      { q: "Why did the price jump right after a score?", a: "That's the score shield. When a score is verified, the same transaction moves the pool to the new fair price. That closes the gap a faster trader would use. If the keeper is short of shares, the move is partial and the next update finishes it." },
      { q: "What's slippage?", a: "Bigger trades move the price more. The ticket shows your average price and the number of shares before you confirm. If the price moves too far while your trade is in flight, the trade is cancelled and nothing is spent." },
      { q: "Does overtime count?", a: "In the NBA and NFL, yes: those markets settle on the final result, including overtime. Soccer markets settle on 90 minutes plus stoppage time, without extra time or penalties." },
      { q: "What happens if a soccer match is drawn?", a: "Each soccer market asks one question: will the home team win? One side pays if they do. The other side pays if the match is drawn or the away team wins, and it is labelled that way, for example \"LIV or draw\"." },
    ],
  },
  {
    title: "Scores and settlement",
    items: [
      { q: "Where do scores come from?", a: "Two independent public sources: ESPN and CBS Sports. Live updates go out when the fastest source has them. A final score is only written when both sources report exactly the same result." },
      { q: "How do I know a score is real?", a: <>Every update is written to the open ScoreFeed program on Solana with a sequence number, a timestamp and the sources that agreed. The game page lists every update with a link to its transaction, and the <Link href="/stats" className="font-semibold text-[#c4b0ff]">stats page</Link> shows all of them.</> },
      { q: "When do I get paid?", a: "After the final is recorded there's a 30-minute window for official corrections. Then the market settles, and you can claim $1 per winning share from the game page. Usually that's about half an hour after the buzzer." },
      { q: "What if a score is wrong?", a: "During the 30-minute window an official correction can replace the final, and the update is visible on-chain. After the window the result is locked." },
      { q: "What if a game is postponed?", a: "No market settles without a two-source final. A postponed game's market stays unsettled until the game is completed and both sources report the result." },
    ],
  },
  {
    title: "Liquidity and safety",
    items: [
      { q: "Who's on the other side of my trade?", a: "A pool of liquidity in the pm-AMM, a market maker designed by Paradigm for outcomes that behave like a running score. You always trade against the pool, so there's always a price." },
      { q: "Can I provide liquidity?", a: <>Yes. Open any game and use Provide liquidity under the trade ticket to deposit USDC into its pool, and withdraw it while the market is open. On devnet you are also paid your share of what the shield captures while you are in the pool, in USDC when the market settles. See <Link href="/liquidity" className="font-semibold text-[#c4b0ff]">Provide liquidity</Link> for how it works and the risks.</> },
      { q: "What is a player pool?", a: "A pot for one game that players fund themselves. You pick a side and stake before the start, and the side that's right splits the whole pot in proportion to its stakes. There's no early cash out. The pool launches at the start if both sides have at least 1% of the pot. Otherwise every stake can be taken back from the game page." },
      { q: "What if a pool is never settled?", a: "Stakes sit in the pm-AMM program, not with Vantline. If a pool doesn't launch, the program refunds it. If it launches but isn't settled within a day of its market closing, anyone can call it off and every stake is returned." },
      { q: "Does Vantline hold my funds?", a: "No. Trades go straight from your wallet to the on-chain pool, and winnings are claimed back to your wallet. On devnet the test wallet's key lives only in your browser." },
      { q: "What does Vantline control?", a: "The keeper posts scores and opens markets. The ScoreFeed program stops it from posting updates out of order or changing a final once the 30-minute window closes. The keeper itself compares the two sources, and its key settles the markets, so you are trusting it to do both honestly. Every update and settlement is on-chain for anyone to check against the real result." },
      { q: "Is this legal where I live?", a: <>Prediction markets are restricted in some places. You're responsible for following the rules where you are, and you must be 18 or older. Read our <Link href="/terms" className="font-semibold text-[#c4b0ff]">terms</Link> and <Link href="/responsible-play" className="font-semibold text-[#c4b0ff]">responsible play</Link> pages.</> },
    ],
  },
];

/** The plain text of an answer, so search also covers answers that contain links. */
function textOf(n: React.ReactNode): string {
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(textOf).join("");
  return isValidElement<{ children?: React.ReactNode }>(n) ? textOf(n.props.children) : "";
}

export default function Faq() {
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return SECTIONS;
    return SECTIONS.map((sec) => ({ ...sec, items: sec.items.filter((i) => i.q.toLowerCase().includes(s) || textOf(i.a).toLowerCase().includes(s)) })).filter((s) => s.items.length);
  }, [q]);
  return (
    <PageShell eyebrow="Help" title="Frequently asked questions" intro="Everything about trading live games on Vantline, from your first trade to how a market settles.">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions" className="h-12 w-full rounded-xl border border-line bg-panel px-4 text-[15px] outline-none placeholder:text-dim focus:border-brand/60" />
      <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto">
        {SECTIONS.map((s) => (
          <a key={s.title} href={`#${s.title.toLowerCase().replace(/\W+/g, "-")}`} className="shrink-0 rounded-full bg-panel-2 px-3.5 py-1.5 text-[12px] font-bold text-muted hover:text-text">{s.title}</a>
        ))}
      </div>
      {filtered.map((sec) => (
        <section key={sec.title} id={sec.title.toLowerCase().replace(/\W+/g, "-")} className="mt-10 scroll-mt-24">
          <h2 className="text-[13px] font-bold uppercase tracking-[0.14em] text-dim">{sec.title}</h2>
          <div className="mt-3 space-y-2.5">
            {sec.items.map((i) => (
              <details key={i.q} className="card group p-5 open:border-line-2">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-semibold">
                  {i.q}
                  <span className="text-[20px] text-muted transition group-open:rotate-45">+</span>
                </summary>
                <div className="mt-3 text-[14px] leading-relaxed text-muted">{i.a}</div>
              </details>
            ))}
          </div>
        </section>
      ))}
      {filtered.length === 0 && <p className="mt-10 text-center text-muted">No questions match “{q}”.</p>}
      <div className="card mt-14 flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
        <div>
          <p className="font-bold">Still stuck?</p>
          <p className="text-[14px] text-muted">Open an issue on GitHub and we&apos;ll get back to you.</p>
        </div>
        <a href="https://github.com/angelraph/vantline/issues" target="_blank" rel="noreferrer" className="rounded-xl bg-brand-grad px-5 py-2.5 text-[14px] font-bold text-white">Ask a question</a>
      </div>
    </PageShell>
  );
}
