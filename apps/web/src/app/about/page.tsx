import type { Metadata } from "next";
import Link from "next/link";
import { PageShell, Prose } from "@/components/PageShell";

export const metadata: Metadata = { title: "About", description: "Why Vantline exists and where it's going." };

export default function About() {
  return (
    <PageShell eyebrow="About" title={<>The game doesn&apos;t stop <span className="text-gradient">at tip-off.</span></>} intro="Most of the action in sports happens after the game starts. Vantline is built for that part.">
      <Prose>
        <p>
          More than half of all sports trading now happens while games are being played. Yet on-chain, live markets barely exist. The reason is simple: an automated market can&apos;t keep up with a score. Every basket leaves a stale price behind, someone trades it, and the people who funded the pool lose. After a few games they leave.
        </p>
        <p>
          Vantline fixes the timing. Scores are written to Solana, and a final needs two independent feeds to agree, and the same transaction moves the market to the new fair price. Solana makes this possible: blocks land in under half a second and cost a fraction of a cent, so a market can reprice on every possession.
        </p>
        <p>
          The pricing comes from the pm-AMM, which Paradigm designed for outcomes that move like a running score. We think it&apos;s the right engine for live sports, and Vantline is our attempt to prove it with real games every night.
        </p>
        <h2>What&apos;s next</h2>
        <ul>
          <li>More markets per game: halves, quarters and next-score.</li>
          <li>More leagues: college basketball, the NHL and international football.</li>
          <li>More independent score sources and keepers, with a public dispute flow.</li>
          <li>A shared liquidity vault across every game, with per-LP shield reporting.</li>
          <li>Native embeds inside wallets and sports media.</li>
        </ul>
        <h2>Open by default</h2>
        <p>
          The ScoreFeed program, the keeper and this app are open source on <a href="https://github.com/angelraph/vantline" target="_blank" rel="noreferrer">GitHub</a>. Every score, rebalance and settlement is on-chain and linked from the <Link href="/stats">stats page</Link>.
        </p>
      </Prose>
    </PageShell>
  );
}
