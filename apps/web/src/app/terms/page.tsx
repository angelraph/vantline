import type { Metadata } from "next";
import { PageShell, Prose } from "@/components/PageShell";

export const metadata: Metadata = { title: "Terms", description: "Terms of use for Vantline." };

export default function Terms() {
  return (
    <PageShell eyebrow="Legal" title="Terms of use" intro="Last updated December 2026. Please read these before you trade.">
      <Prose>
        <h2>1. What Vantline is</h2>
        <p>Vantline is software that lets you interact with prediction markets on the Solana blockchain. Markets run on the pm-AMM program and settle using records in the open ScoreFeed program. Vantline never takes custody of your funds; you trade from your own wallet.</p>
        <h2>2. Eligibility</h2>
        <p>You must be at least 18 years old, or the age of majority where you live if that is higher. You may not use Vantline where prediction markets or event contracts are prohibited, or if you are subject to sanctions. You are responsible for knowing and following the laws that apply to you.</p>
        <h2>3. Devnet and mainnet</h2>
        <p>On devnet, all tokens are test tokens with no monetary value, and the test wallet created in your browser is for trying the product only. On mainnet you use real USDC and real transactions that cannot be reversed.</p>
        <h2>4. Risks</h2>
        <ul>
          <li>You can lose the full amount you put into any position.</li>
          <li>Prices can move quickly, and transactions can fail or settle at a different price within the limits shown.</li>
          <li>Scores come from third-party sources and are posted by an automated keeper. Delays and errors are possible, and corrections are only accepted during the challenge window.</li>
          <li>Smart contracts may contain bugs. Neither the pm-AMM program nor the ScoreFeed program has had a formal audit.</li>
          <li>Blockchain networks can be congested or unavailable.</li>
        </ul>
        <h2>5. Settlement</h2>
        <p>An NBA or NFL market resolves to the team that wins the game, including overtime. A soccer market asks whether the home team wins in 90 minutes plus stoppage time, so a draw counts as no. The result is the one recorded on the ScoreFeed program after two sources agree and the challenge window closes. That on-chain record is final.</p>
        <h2>6. No advice</h2>
        <p>Nothing on Vantline is financial, investment or legal advice. Prices and fair values are estimates, not guarantees.</p>
        <h2>7. Changes</h2>
        <p>We may update these terms. Material changes will be posted on this page with a new date.</p>
        <h2>8. Liability</h2>
        <p>Vantline is provided as is. To the extent the law allows, we are not liable for losses arising from your use of the software, the blockchain, third-party data or wallets.</p>
      </Prose>
    </PageShell>
  );
}
