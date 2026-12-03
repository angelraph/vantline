/**
 * Vantline keeper.
 *
 *   pnpm keeper                       # devnet, live
 *   pnpm keeper -- --dry              # read feeds + plan, send nothing
 *   pnpm keeper -- --cluster mainnet  # requires MAINNET_KEEPER=1 and a funded keeper key
 *
 * Env: KEEPER_KEYPAIR (default keys/keeper-<cluster>.json), DEVNET_RPC / MAINNET_RPC,
 *      LIQUIDITY_USDC (100; mainnet 2), INVENTORY_USDC (25; mainnet 0.5), SPORTS (nba)
 *      Mainnet only: MAINNET_GAMES (required), MAX_MARKETS (1), MIN_SOL (0.005)
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Keypair } from "@solana/web3.js";
import { getClusterConfig, type Cluster } from "@vantline/config";
import type { Sport } from "@vantline/model";
import { Chain, loadKeypair } from "./chain";
import { ConsensusBook } from "./consensus";
import { Engine } from "./engine";
import { fetchCbs } from "./feeds/cbs";
import { fetchEspn } from "./feeds/espn";

const ROOT = join(__dirname, "..", "..");
const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string, d?: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : d;
};

const cluster = (opt("cluster", process.env.CLUSTER ?? "devnet") as Cluster);
const dryRun = flag("dry");
const sports = (process.env.SPORTS ?? "nba").split(",") as Sport[];
const cfg = getClusterConfig(cluster);

// Mainnet spend guards: each market locks ~0.028 SOL of rent for good, so only open the games
// listed in MAINNET_GAMES, at most MAX_MARKETS of them, and keep MIN_SOL in reserve for fees.
const mainnetLimits =
  cluster === "mainnet"
    ? {
        games: (process.env.MAINNET_GAMES ?? "").split(",").map((s) => s.trim()).filter(Boolean),
        maxMarkets: Number(process.env.MAX_MARKETS ?? 1),
        minSolLamports: Math.round(Number(process.env.MIN_SOL ?? 0.005) * 1e9),
      }
    : undefined;

function log(msg: string, extra?: Record<string, unknown>) {
  const t = new Date().toISOString().slice(11, 19);
  console.log(`[${t}] ${msg}${extra ? " " + JSON.stringify(extra) : ""}`);
}

function keeperKey(): Keypair {
  const path = process.env.KEEPER_KEYPAIR ?? join(ROOT, "keys", `keeper-${cluster}.json`);
  if (!existsSync(path)) {
    mkdirSync(join(ROOT, "keys"), { recursive: true });
    const kp = Keypair.generate();
    writeFileSync(path, JSON.stringify([...kp.secretKey]));
    log(`generated new keeper key ${kp.publicKey.toBase58()} at ${path}`);
    return kp;
  }
  return loadKeypair(path);
}

async function fundDevnet(chain: Chain) {
  const bal = await chain.outcomeBalances(chain.pm.marketPda(0)).catch(() => ({ usdc: 0 }));
  const sol = await chain.connection.getBalance(chain.keeper.publicKey);
  if (bal.usdc < 500_000_000 || sol < 0.1e9) {
    const r = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: chain.keeper.publicKey.toBase58() }),
    });
    log(`faucet ${r.status}`, (await r.json().catch(() => ({}))) as any);
  }
}

async function main() {
  if (cluster === "mainnet" && !cfg.keeperLive && !dryRun) {
    log("mainnet keeper is disabled (set MAINNET_KEEPER=1 once the keeper wallet is funded). Use --dry to preview.");
    process.exit(1);
  }
  if (cluster === "mainnet" && !mainnetLimits?.games?.length) {
    log("mainnet needs MAINNET_GAMES (comma-separated ESPN game ids or AWAY@HOME), so the keeper only opens markets you chose.");
    process.exit(1);
  }
  const keeper = keeperKey();
  const chain = new Chain(cfg, keeper, { scoreFeedOnThisCluster: cfg.scoreFeedCluster === cluster });
  log(`vantline keeper on ${cfg.label} as ${keeper.publicKey.toBase58()}${dryRun ? " (dry run)" : ""}`);

  if (!dryRun) {
    if (cfg.faucet) await fundDevnet(chain);
    if (chain.feedProgram) log(`scorefeed feed ${(await chain.ensureFeed(1, 2)).toBase58()}`);
  }

  const book = new ConsensusBook(2, 180_000);
  const engine = new Engine(chain, book, {
    dataDir: join(ROOT, "data"),
    liquidityUsdc: Number(process.env.LIQUIDITY_USDC ?? (cluster === "mainnet" ? 2 : 100)),
    inventoryUsdc: Number(process.env.INVENTORY_USDC ?? (cluster === "mainnet" ? 0.5 : 25)),
    limits: mainnetLimits,
    leadSecs: 90 * 60,
    // NFL games are days apart; on devnet open them a day early so there is always a football
    // market to trade. Mainnet keeps the 90-minute default (longer markets cost nothing extra,
    // but a pm-AMM's liquidity thins with the square root of time left).
    leadSecsBySport: cluster === "devnet" ? { nfl: 26 * 3600 } : undefined,
    marketSecsAfterStart: Math.round(3.25 * 3600),
    challengeSecs: 30 * 60,
    dryRun,
    log,
  });

  let lastCbs = 0;
  let lastFaucet = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const started = Date.now();
    for (const sport of sports) {
      try {
        book.ingest(await fetchEspn(sport));
      } catch (e: any) {
        log(`espn ${sport} failed: ${e.message}`);
      }
      if (Date.now() - lastCbs > 12_000) {
        try {
          book.ingest(await fetchCbs(sport));
        } catch (e: any) {
          log(`cbs ${sport} failed: ${e.message}`);
        }
      }
    }
    if (Date.now() - lastCbs > 12_000) lastCbs = Date.now();
    await engine.tick();
    if (cfg.faucet && !dryRun && Date.now() - lastFaucet > 15 * 60_000) {
      lastFaucet = Date.now();
      await fundDevnet(chain).catch(() => {});
    }
    await new Promise((r) => setTimeout(r, Math.max(0, 4000 - (Date.now() - started))));
  }
}

// RPC clients can reject from internal callbacks (e.g. a 429 during confirmation) outside any
// await we control. Log it and keep the loop running rather than dropping every live game.
const firstLine = (e: any) => String(e?.message ?? e).split("\n")[0].trim();
const stamp = () => new Date().toISOString().slice(11, 19);
process.on("unhandledRejection", (e) => console.error(`[${stamp()}] unhandled: ${firstLine(e)}`));
process.on("uncaughtException", (e) => console.error(`[${stamp()}] uncaught: ${firstLine(e)}`));

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
