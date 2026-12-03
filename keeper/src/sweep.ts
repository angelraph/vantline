/**
 * Collect the keeper's liquidity and winnings from markets that have already resolved.
 *
 *   npx tsx src/sweep.ts                      # list what is there, send nothing
 *   npx tsx src/sweep.ts --send               # collect from every resolved market
 *   npx tsx src/sweep.ts --send --only SAC@PHX
 *   ... --cluster mainnet                     # default devnet
 *
 * Env: KEEPER_KEYPAIR, DATA_DIR (default <repo>/data), DEVNET_RPC / MAINNET_RPC
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { getClusterConfig, type Cluster } from "@vantline/config";
import { Chain, loadKeypair } from "./chain";
import type { GameRecord } from "./engine";

const ROOT = join(__dirname, "..", "..");
const args = process.argv.slice(2);
const opt = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main() {
  const cluster = (opt("cluster") ?? "devnet") as Cluster;
  const send = args.includes("--send");
  const only = opt("only");
  const cfg = getClusterConfig(cluster);
  const chain = new Chain(cfg, loadKeypair(process.env.KEEPER_KEYPAIR ?? join(ROOT, "keys", `keeper-${cluster}.json`)), {
    scoreFeedOnThisCluster: false,
  });
  const file = join(process.env.DATA_DIR ?? join(ROOT, "data"), `games-${cluster}.json`);
  const games = Object.values(JSON.parse(readFileSync(file, "utf8")) as Record<string, GameRecord>);
  const usd = (n: number) => (n / 1e6).toFixed(2);

  for (const g of games) {
    if (!g.market || (only && `${g.away}@${g.home}` !== only)) continue;
    const market = new PublicKey(g.market);
    const m = await chain.pm.fetchMarket(market);
    if (!m?.resolved) continue;
    const before = await chain.outcomeBalances(market);
    const lp = await chain.pm.fetchLpPosition(market, chain.keeper.publicKey);
    console.log(`${g.key} lp=${lp ? "yes" : "no"} yes=${usd(before.yes)} no=${usd(before.no)}`);
    if (!send) continue;
    const r = await chain.recoverSettled(market);
    const after = await chain.outcomeBalances(market);
    console.log(`  usdc ${usd(before.usdc)} -> ${usd(after.usdc)}  residuals=${r.residualsSig ?? "-"} claim=${r.claimSig ?? "-"}`);
    for (const e of r.errors) console.log(`  ${e}`);
    await new Promise((res) => setTimeout(res, 1500)); // public devnet RPC throttles
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
