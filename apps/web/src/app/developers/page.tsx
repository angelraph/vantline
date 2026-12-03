import type { Metadata } from "next";
import { PageShell, Prose } from "@/components/PageShell";
import { SCOREFEED_DEVNET, PM_AMM_PROGRAM } from "@vantline/config";

export const metadata: Metadata = { title: "Embed & developers", description: "Embed a live Vantline market, use the Blink, and read the open ScoreFeed program." };

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-xl border border-line bg-bg-2 p-4 font-mono text-[12.5px] leading-relaxed text-muted">{children}</pre>;
}

export default function Developers() {
  return (
    <PageShell eyebrow="Developers" title="Build on live markets" intro="Embed a market in a page, share it as a Blink, or read verified scores straight from Solana. Everything here is public and needs no API key.">
      <Prose>
        <h2>Embed widget</h2>
        <p>Drop a live market into any page. It shows the score, the clock and both teams&apos; prices, and links through to trade.</p>
      </Prose>
      <div className="mt-4">
        <Code>{`<iframe
  src="https://vantline.vercel.app/embed/<espn-game-id>"
  width="380" height="250"
  style="border:0;border-radius:16px"
  loading="lazy"></iframe>`}</Code>
      </div>
      <Prose>
        <p>Add <code>?cluster=mainnet</code> to show mainnet prices. Copy a ready-made snippet from the Share card on any game page.</p>

        <h2>Blinks (Solana Actions)</h2>
        <p>Every game is a Solana Action. Wallets and sites that support Blinks render it with buy buttons for both teams.</p>
      </Prose>
      <div className="mt-4">
        <Code>{`GET  /api/actions/game/<id>?cluster=devnet
POST /api/actions/game/<id>?side=home&amount=10   { "account": "<wallet>" }
     -> { transaction: <base64>, message }

# discovery
GET  /actions.json`}</Code>
      </div>
      <Prose>
        <h2>JSON endpoints</h2>
        <ul>
          <li><code>GET /api/games?cluster=devnet</code> — today&apos;s games with score, clock, fair value and market state.</li>
          <li><code>GET /api/game/&lt;id&gt;</code> — one game plus its full on-chain history and shield records.</li>
          <li><code>GET /api/scores?date=YYYYMMDD&amp;sports=nba,nfl,soccer</code> — scoreboard for any date.</li>
          <li><code>GET /api/stats</code> — network totals read from chain.</li>
        </ul>

        <h2>ScoreFeed program</h2>
        <p>
          Program <code>{SCOREFEED_DEVNET}</code> on devnet. A feed account (<code>[&quot;feed&quot;, authority]</code>) owns one game account per game (<code>[&quot;game&quot;, feed, game_id as u64 LE]</code>).
        </p>
        <ul>
          <li><b>post_update</b> — sequence must be exactly last + 1, period can&apos;t go backwards, live updates need the feed&apos;s live quorum.</li>
          <li><b>finalize</b> — needs the final quorum (two sources) and a non-tied score. Starts a 30-minute challenge window.</li>
          <li><b>correct_final</b> — only inside the window. <b>set_market</b> links the pm-AMM market the game settles.</li>
          <li>Events: <code>GameCreated</code>, <code>ScoreUpdated</code>, <code>GameFinal</code>. Sources bitmap: 1 = ESPN, 2 = CBS Sports.</li>
        </ul>
      </Prose>
      <div className="mt-4">
        <Code>{`import { BorshAccountsCoder } from "@coral-xyz/anchor";
import idl from "./scorefeed.json";

const coder = new BorshAccountsCoder(idl);
const info = await connection.getAccountInfo(gamePda);
const game = coder.decode("game", info.data);
// { seq, status, period, clockMs, homeScore, awayScore, fairBps, sources, market, ... }`}</Code>
      </div>
      <Prose>
        <h2>Shield records</h2>
        <p>
          Each rebalance carries an SPL Memo prefixed with <code>vantline:</code>, for example <code>{`{"shield":1,"g":"401810123","seq":42,"dir":"noToYes","pb":4890,"pa":6320,"fair":6320,"cap":3727479}`}</code>. <code>pb</code>/<code>pa</code> are the pool price before and after in basis points, and <code>cap</code> is the value kept for LPs in micro-USDC.
        </p>
        <h2>Markets</h2>
        <p>Markets are standard pm-AMM markets (program <code>{PM_AMM_PROGRAM}</code>). YES is the home team, NO is the away team. Use <code>@pm-amm/sdk</code> to quote and trade.</p>
      </Prose>
    </PageShell>
  );
}
