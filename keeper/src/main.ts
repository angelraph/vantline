/**
 * Vantline keeper.
 *
 *   pnpm keeper                       # devnet, live
 *   pnpm keeper -- --dry              # read feeds + plan, send nothing
 *   pnpm keeper -- --cluster mainnet  # requires MAINNET_KEEPER=1 and a funded keeper key
 *
 * Env: KEEPER_KEYPAIR (default keys/keeper-<cluster>.json), DEVNET_RPC / MAINNET_RPC,
 *      LIQUIDITY_USDC (100), INVENTORY_USDC (25), SPORTS (nba)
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
    liquidityUsdc: Number(process.env.LIQUIDITY_USDC ?? (cluster === "mainnet" ? 0 : 100)),
    inventoryUsdc: Number(process.env.INVENTORY_USDC ?? (cluster === "mainnet" ? 0 : 25)),
    leadSecs: 90 * 60,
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
