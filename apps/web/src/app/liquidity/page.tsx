import type { Metadata } from "next";
import Link from "next/link";
import { PageShell, Prose } from "@/components/PageShell";

export const metadata: Metadata = { title: "Provide liquidity", description: "How liquidity works in Vantline's live markets, what the score shield does, and the risks." };

export default function Liquidity() {
  return (
    <PageShell eyebrow="Liquidity" title={<>Be the market <span className="text-gradient">behind every game.</span></>} intro="Every Vantline market is a pm-AMM pool. Liquidity providers make the price possible, and the score shield takes the trade a sniper would have made.">
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { k: "Pool type", v: "Dynamic pm-AMM", n: "Liquidity tightens as √(time left)" },
          { k: "Shield", v: "Every score", n: "Pool moved to fair value in the same tx" },
          { k: "Settlement", v: "Two-source final", n: "30-minute challenge window" },
        ].map((t) => (
          <div key={t.k} className="card p-5">
            <div className="text-[12px] font-semibold text-muted">{t.k}</div>
            <div className="mt-1 text-[18px] font-extrabold">{t.v}</div>
            <div className="mt-1 text-[12px] text-dim">{t.n}</div>
          </div>
        ))}
      </div>
      <div className="mt-12">
        <Prose>
          <h2>How a pool works</h2>
          <p>
            When you add liquidity to a game, your USDC is split into both teams&apos; shares and placed in the pool. Traders buy and sell against it. The pm-AMM is built so that, as the game clock runs down, the pool hands out its value at a steady rate rather than all at once in the last minute.
          </p>
          <h2>What the shield does</h2>
          <p>
            In an ordinary in-play pool, every score is a gift to whoever trades first. The price is stale for a few seconds and the pool sells the newly likely winner too cheaply. Over a game that can add up to most of the pool&apos;s edge.
          </p>
          <p>
            Vantline moves the pool to the new fair price in the same transaction that records the score, using fee-free swaps between the two teams&apos; shares. The value that would have gone to a sniper goes to Vantline's keeper, which supplies the starting liquidity. Other providers don't receive a share of it yet. Each rebalance logs the amount on-chain, and the game page shows the running total.
          </p>
          <h2>Risks</h2>
          <ul>
            <li>You can lose money. A pool ends the game holding mostly the losing team&apos;s shares, which are worth nothing. The trading fee goes to the protocol and the market creator, and the shield&apos;s gains go to the keeper, so neither makes up for that loss today.</li>
            <li>The shield depends on the keeper being online. If it stops, scores stop updating and the pool behaves like an ordinary AMM until it&apos;s back.</li>
            <li>Smart contracts can have bugs. The pm-AMM program and Vantline&apos;s ScoreFeed program are open source, but neither has had a formal audit yet.</li>
          </ul>
          <h2>Adding liquidity today</h2>
          <p>
            During the beta, Vantline provides the starting liquidity for every market. You can add your own to any open market directly through the pm-AMM program (<code>deposit_liquidity</code>). A one-click deposit, a shared vault across all games and per-LP shield reporting are next on the list.
          </p>
        </Prose>
      </div>
      <div className="mt-10 flex flex-wrap gap-3">
        <Link href="/stats" className="rounded-xl bg-brand-grad px-5 py-3 text-[14px] font-bold text-white">See shield results</Link>
        <Link href="/developers" className="rounded-xl border border-line-2 px-5 py-3 text-[14px] font-bold">Developer docs</Link>
      </div>
    </PageShell>
  );
}
