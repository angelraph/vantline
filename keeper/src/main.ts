/**
 * Vantline keeper.
 *
 *   pnpm keeper                       # devnet, live
 *   pnpm keeper -- --dry              # read feeds + plan, send nothing
 *   pnpm keeper -- --cluster mainnet  # requires MAINNET_KEEPER=1 and a funded keeper key
 *
 * Env: KEEPER_KEYPAIR (default keys/keeper-<cluster>.json), DEVNET_RPC / MAINNET_RPC,
 *      DATA_DIR / KEYS_DIR (default <repo>/data, <repo>/keys), PORT (serves /health when set),
 *      LIQUIDITY_USDC (100; mainnet 2), INVENTORY_USDC (25; mainnet 0.5), SPORTS (nba), where "soccer" means every soccer league
 *      Mainnet only: MAINNET_GAMES (required, unless MAINNET_POOLS=1), MAX_MARKETS (1), MIN_SOL (0.005)
 */
import { LpShare } from "./lpshare";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:http";
import { Keypair } from "@solana/web3.js";
import { getClusterConfig, type Cluster } from "@vantline/config";
import { ALL_SPORTS, REWIND, SOCCER_SPORTS, isSoccer, isSport } from "@vantline/model";
import { Chain, loadKeypair } from "./chain";
import { ConsensusBook } from "./consensus";
import { Engine } from "./engine";
import { PoolKeeper } from "./pools";
import { RewindKeeper } from "./rewind";
import { fetchCbs } from "./feeds/cbs";
import { fetchEspn } from "./feeds/espn";
import { SoccerPoller } from "./soccer-poll";

const ROOT = join(__dirname, "..", "..");
// On a server both folders sit on a persistent volume; locally they are <repo>/data and <repo>/keys.
const DATA = process.env.DATA_DIR ?? join(ROOT, "data");
const KEYS = process.env.KEYS_DIR ?? join(ROOT, "keys");
const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const opt = (n: string, d?: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : d;
};

const cluster = (opt("cluster", process.env.CLUSTER ?? "devnet") as Cluster);
const dryRun = flag("dry");
const wanted = (process.env.SPORTS ?? "nba").split(",").flatMap((s) => (s === "soccer" ? SOCCER_SPORTS : s === "all" ? ALL_SPORTS : [s]));
for (const s of wanted) if (!isSport(s)) throw new Error(`unknown sport "${s}" in SPORTS`);
const sports = wanted.filter(isSport).filter((s) => !isSoccer(s));
const soccer = wanted.filter(isSport).filter(isSoccer);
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

// With MAINNET_POOLS=1 and no MAINNET_GAMES, the keeper opens no markets of its own. It only launches
// and settles pools that users opened and paid for, so it needs no funding.
const poolsOnly = cluster === "mainnet" && cfg.pools && !mainnetLimits?.games.length;

function log(msg: string, extra?: Record<string, unknown>) {
  const t = new Date().toISOString().slice(11, 19);
  console.log(`[${t}] ${msg}${extra ? " " + JSON.stringify(extra) : ""}`);
}

function keeperKey(): Keypair {
  const path = process.env.KEEPER_KEYPAIR ?? join(KEYS, `keeper-${cluster}.json`);
  if (!existsSync(path)) {
    mkdirSync(KEYS, { recursive: true });
    const kp = Keypair.generate();
    writeFileSync(path, JSON.stringify([...kp.secretKey]));
    log(`generated new keeper key ${kp.publicKey.toBase58()} at ${path}`);
    return kp;
  }
  return loadKeypair(path);
}

/**
 * Two keepers on one wallet fight over sequence numbers. The running one refreshes this file every
 * loop; a file that is stale, or whose process is gone, is taken over.
 */
const LOCK = join(DATA, `keeper-${cluster}.lock`);
function takeLock(): boolean {
  mkdirSync(DATA, { recursive: true });
  if (existsSync(LOCK) && Date.now() - statSync(LOCK).mtimeMs < 60_000) {
    const pid = Number(readFileSync(LOCK, "utf8"));
    try {
      if (pid && pid !== process.pid) {
        process.kill(pid, 0);
        return false;
      }
    } catch {
      // that process is gone
    }
  }
  writeFileSync(LOCK, String(process.pid));
  return true;
}

const perSoccer = <T,>(v: T) => Object.fromEntries(SOCCER_SPORTS.map((s) => [s, v]));

async function fundDevnet(chain: Chain) {
  const bal = await chain.outcomeBalances(chain.pm.marketPda(0)).catch(() => ({ usdc: 0 }));
  const sol = await chain.connection.getBalance(chain.keeper.publicKey);
  if (bal.usdc < 500_000_000 || sol < 0.1e9) {
    const r = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: chain.keeper.publicKey.toBase58() }),
      signal: AbortSignal.timeout(20_000),
    });
    log(`faucet ${r.status}`, (await r.json().catch(() => ({}))) as any);
  }
}

async function main() {
  if (cluster === "mainnet" && !cfg.keeperLive && !dryRun) {
    log("mainnet keeper is disabled (set MAINNET_KEEPER=1 once the keeper wallet is funded). Use --dry to preview.");
    process.exit(1);
  }
  if (cluster === "mainnet" && !mainnetLimits?.games?.length && !poolsOnly) {
    log("mainnet needs MAINNET_GAMES (comma-separated ESPN game ids or AWAY@HOME), so the keeper only opens markets you chose.");
    process.exit(1);
  }
  if (!dryRun && !takeLock()) {
    log("another keeper is already running on this cluster");
    process.exit(1);
  }
  const keeper = keeperKey();
  const chain = new Chain(cfg, keeper, { scoreFeedOnThisCluster: cfg.scoreFeedCluster === cluster });
  log(`vantline keeper on ${cfg.label} as ${keeper.publicKey.toBase58()}${dryRun ? " (dry run)" : ""}`);

  if (!dryRun) {
    if (cfg.faucet) await fundDevnet(chain).catch((e) => log(`faucet: ${firstLine(e)}`));
    if (chain.feedProgram) log(`scorefeed feed ${(await chain.ensureFeed(1, 2)).toBase58()}`);
  }

  const book = new ConsensusBook(2, 180_000);
  const engine = new Engine(chain, book, {
    dataDir: DATA,
    liquidityUsdc: Number(process.env.LIQUIDITY_USDC ?? (cluster === "mainnet" ? 2 : 100)),
    inventoryUsdc: Number(process.env.INVENTORY_USDC ?? (cluster === "mainnet" ? 0.5 : 25)),
    limits: mainnetLimits,
    leadSecs: 90 * 60,
    // NFL games are days apart; on devnet open them a day early so there is always a football
    // market to trade. Mainnet keeps the 90-minute default (longer markets cost nothing extra,
    // but a pm-AMM's liquidity thins with the square root of time left).
    leadSecsBySport: cluster === "devnet" ? { nfl: 26 * 3600, ...perSoccer(24 * 3600) } : undefined,
    marketSecsAfterStart: Math.round(3.25 * 3600),
    // NFL games often run past 3h15; the pool must stay open (and shielded) to the end.
    // A soccer match is over about two hours after kickoff; the rest is slack for delays.
    marketSecsBySport: { nfl: 4 * 3600, ...perSoccer(2.5 * 3600) },
    // A weekend has dozens of matches open at once, so each gets a smaller pool.
    sizeBySport: cluster === "devnet" ? perSoccer({ liquidityUsdc: 40, inventoryUsdc: 10 }) : undefined,
    challengeSecs: 30 * 60,
    lpShare: !cfg.realMoney && !dryRun ? new LpShare(chain, DATA, log) : undefined,
    dryRun,
    log,
  });

  const pools = cfg.pools && !dryRun ? new PoolKeeper(chain, book, { dataDir: DATA, depositLamports: cfg.poolDepositLamports, challengeSecs: 30 * 60, log }) : null;

  startRewind();

  // CBS is slower and fails more often than ESPN, so it runs on its own schedule.
  let cbsBusy = false;
  let lastCbs = 0;
  const pollCbs = async () => {
    if (cbsBusy || Date.now() - lastCbs < 12_000) return;
    cbsBusy = true;
    await Promise.all(sports.map((s) => fetchCbs(s).then((g) => book.ingest(g)).catch((e) => log(`cbs ${s} failed: ${firstLine(e)}`))));
    lastCbs = Date.now();
    cbsBusy = false;
  };
  const ingest = book.ingest.bind(book);
  const soccerPollers = [
    new SoccerPoller("espn", fetchEspn, ingest, log, soccer),
    new SoccerPoller("cbs", fetchCbs, ingest, log, soccer, (key) => book.meta(key)?.startTs),
  ];
  // Both scoreboards move on to the next day, so unsettled older games are fetched by date.
  let lastCatchUp = 0;
  const catchUp = async () => {
    if (Date.now() - lastCatchUp < 60_000) return;
    lastCatchUp = Date.now();
    for (const { sport, ymd } of [...engine.missingDates(), ...(pools?.missingDates() ?? [])]) {
      for (const get of [fetchEspn, fetchCbs]) {
        await get(sport, ymd).then((g) => book.ingest(g)).catch((e) => log(`${get === fetchEspn ? "espn" : "cbs"} ${sport} ${ymd} failed: ${firstLine(e)}`));
      }
    }
  };

  let lastFaucet = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const started = Date.now();
    lastLoop = started;
    if (!dryRun) writeFileSync(LOCK, String(process.pid));
    void pollCbs();
    for (const p of soccerPollers) void p.poll();
    await Promise.all(sports.map((s) => fetchEspn(s).then((g) => book.ingest(g)).catch((e) => log(`espn ${s} failed: ${firstLine(e)}`))));
    void catchUp();
    // Not awaited: a slow transaction for one game must not delay the next look at the others.
    void pools?.tick().catch((e) => log(`pools: ${firstLine(e)}`));
    if (!poolsOnly) void engine.tick().catch((e) => log(`tick: ${firstLine(e)}`));
    if (cfg.faucet && !dryRun && Date.now() - lastFaucet > 15 * 60_000) {
      lastFaucet = Date.now();
      void fundDevnet(chain).catch(() => {});
    }
    await new Promise((r) => setTimeout(r, Math.max(500, 4000 - (Date.now() - started))));
  }
}

/** Rewind needs its own wallet (src/rewind-setup.ts) and its game library (src/rewind-library.ts). */
function startRewind() {
  const key = join(KEYS, "rewind-devnet.json");
  const library = join(DATA, "rewind-library.json");
  if (cluster !== "devnet" || dryRun || !existsSync(key) || !existsSync(library)) return;
  const chain = new Chain(cfg, loadKeypair(key), { scoreFeedOnThisCluster: false });
  const rewind = new RewindKeeper(chain, JSON.parse(readFileSync(library, "utf8")), {
    dataDir: DATA,
    liquidityUsdc: REWIND.liquidityUsdc,
    inventoryUsdc: 120,
    maxPerDay: Number(process.env.REWIND_PER_DAY ?? 40),
    minSolLamports: 0.08e9,
    twin: process.env.REWIND_ARENA !== "0",
    sniperDelaySecs: Number(process.env.SNIPER_DELAY ?? 6),
    log,
  });
  setInterval(() => void rewind.tick(), 700);
  log(`rewind ready as ${chain.keeper.publicKey.toBase58()}`);
}

/**
 * Health check for a hosting platform: 200 while the main loop has run in the last 90 seconds.
 * A stuck loop returns 503, so the platform restarts the container.
 */
let lastLoop = Date.now();
if (process.env.PORT) {
  createServer((req, res) => {
    const ago = Math.round((Date.now() - lastLoop) / 1000);
    res.writeHead(ago < 90 ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: ago < 90, cluster, lastLoopSecsAgo: ago, uptimeSecs: Math.round(process.uptime()) }));
  }).listen(Number(process.env.PORT));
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
