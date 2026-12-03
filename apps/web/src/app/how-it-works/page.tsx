import type { Metadata } from "next";
import Link from "next/link";
import { PageShell, Prose } from "@/components/PageShell";

export const metadata: Metadata = { title: "How it works", description: "How Vantline prices live games, verifies scores on Solana and protects liquidity providers." };

const STEPS = [
  {
    n: "01",
    title: "A market opens before tip-off",
    body: "Before each game (90 minutes ahead in the NBA, about a day in the NFL and soccer), the keeper creates a pm-AMM market and seeds it at the pregame line. If the home team is a 6.5-point favourite, the market opens near 72%, not 50%.",
  },
  {
    n: "02",
    title: "Scores are checked against two feeds",
    body: "During the game the keeper reads ESPN every few seconds and CBS Sports alongside it. A live update can go out on the fastest source; a final score needs both sources to report the same numbers.",
  },
  {
    n: "03",
    title: "Score, price and proof land together",
    body: "Each update is one Solana transaction. It writes the score to the ScoreFeed program, swaps the pool to the new fair price using fee-free YES/NO swaps, and records the value captured in a memo.",
  },
  {
    n: "04",
    title: "You trade against a fresh price",
    body: "Buy either team, sell part of your position, or cash out all of it whenever you like. Every trade quotes off a pool that already reflects the latest score.",
  },
  {
    n: "05",
    title: "The final is written, then settled",
    body: "When both feeds agree on the final, it is posted on-chain and a 30-minute window opens for official corrections. After that the market settles and each winning share redeems for $1.",
  },
];

export default function HowItWorks() {
  return (
    <PageShell eyebrow="How it works" title={<>A price that keeps up <span className="text-gradient">with the game.</span></>} intro="Vantline has three parts: a market for every game, an open on-chain score feed, and a shield that keeps the market honest the instant a score changes.">
      <ol className="relative space-y-4 border-l border-line-2 pl-6">
        {STEPS.map((s) => (
          <li key={s.n} className="card relative p-5">
            <span className="absolute -left-[38px] top-5 flex h-6 w-6 items-center justify-center rounded-full bg-brand-grad text-[10px] font-extrabold text-white">{Number(s.n)}</span>
            <h2 className="text-[17px] font-bold">{s.title}</h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{s.body}</p>
          </li>
        ))}
      </ol>

      <div className="mt-14">
        <Prose>
          <h2>The pricing model</h2>
          <p>
            Basketball scores move roughly like a random walk: lots of small steps in either direction. The fair chance that the home team wins is
            <code>P = Φ((margin − spread · f) / (σ · √f))</code>, where <code>margin</code> is the current home lead, <code>f</code> is the share of regulation still to play, <code>spread</code> is the pregame home line (negative when the home team is favoured) and <code>σ</code> is how much a full game&apos;s margin typically varies (about 12 points in the NBA, 13.5 in the NFL).
          </p>
          <p>Early in the game the line dominates and a basket barely moves the price. In the last two minutes one possession can swing it by 20 points. The model and the pool both account for that.</p>

          <p>Soccer scores are too rare for that formula, so those markets count goals instead. The bookmakers&apos; three-way odds and goal line say how many goals each side is expected to score, and the chance that the home team finishes ahead follows from the score and the time left. A draw is not a home win. Because a match can go a long time without a goal, the price is also refreshed as the clock runs down.</p>

          <h2>Why the pm-AMM</h2>
          <p>
            The pm-AMM was designed by Paradigm for exactly this kind of outcome. Its price is <code>Φ((y − x) / L)</code> and, in the dynamic version, the liquidity parameter shrinks with the square root of the time left. That matches how a game clock compresses uncertainty, so liquidity providers lose value at a steady, predictable rate instead of all at once near the end.
          </p>

          <h2>The score shield</h2>
          <p>
            Every in-play market has the same weak point. A basket happens, the pool still shows the old price for a few seconds, and fast traders buy the side that just became more likely. That profit comes straight out of the liquidity providers&apos; pockets. On most venues it is large enough to make in-play liquidity unprofitable.
          </p>
          <p>
            Vantline closes that window. The transaction that records the score also moves the pool to the new fair price, using free YES↔NO swaps from the keeper&apos;s inventory. If the inventory runs short, the move is partial and the next update finishes it. The value captured is logged in a memo with the transaction, so anyone can add up what the shield has captured. Today it goes to Vantline&apos;s keeper, which supplies the starting liquidity. That running total is on the <Link href="/stats">stats page</Link>.
          </p>

          <h2>ScoreFeed, an open program</h2>
          <p>
            Scores live in an Anchor program on Solana. Each game has its own account with a sequence number that can only go up, the period and clock, both scores, the model&apos;s fair value and a bitmap of which sources agreed. Finals need a two-source quorum, and an NBA final cannot be tied. Any app can read these accounts, and every market links to the record it settles on.
          </p>

          <h2>What is trusted, and what isn&apos;t</h2>
          <p>
            Today the keeper is run by Vantline. The program stops it from posting scores out of order or changing a final after the challenge window. The keeper itself compares the two sources and its key settles the markets, so you are trusting it to do both honestly. Every action is public on Solana. Next steps are more independent sources, more keepers signing the same update, and a public dispute flow.
          </p>
        </Prose>
      </div>
      <div className="mt-10 flex flex-wrap gap-3">
        <Link href="/markets" className="rounded-xl bg-brand-grad px-5 py-3 text-[14px] font-bold text-white">Try a live market</Link>
        <Link href="/faq" className="rounded-xl border border-line-2 px-5 py-3 text-[14px] font-bold">Read the FAQ</Link>
      </div>
    </PageShell>
  );
}
