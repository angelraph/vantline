/**
 * Cluster configuration behind the app's Devnet / Mainnet switch.
 *
 * pm-AMM is deployed at the same program id on both clusters; only the USDC mint differs.
 * The ScoreFeed program lives on devnet. On mainnet, markets reference the devnet
 * ScoreFeed records as their public score proofs (zero deploy cost), until a mainnet
 * ScoreFeed is deployed (set NEXT_PUBLIC_MAINNET_SCOREFEED / MAINNET_SCOREFEED).
 */

export type Cluster = "devnet" | "mainnet";

export interface ClusterConfig {
  cluster: Cluster;
  label: string;
  rpc: string;
  /** Websocket for subscriptions when rpc is a relay that only does HTTP. */
  wsEndpoint?: string;
  pmAmmProgram: string;
  usdcMint: string;
  /** ScoreFeed program used for score proofs + settlement evidence. */
  scoreFeedProgram: string;
  /** Cluster on which scoreFeedProgram lives (mainnet falls back to devnet proofs). */
  scoreFeedCluster: Cluster;
  /** Real-money cluster: UI shows a warning and never auto-funds burner wallets. */
  realMoney: boolean;
  faucet: boolean;
  /** Whether the Vantline keeper runs on this cluster (auto markets + score shield). */
  keeperLive: boolean;
  /** Keeper wallet on this cluster: creates markets and settles user-funded pools. */
  keeper: string;
  /** Wallet that runs Rewind rounds. Devnet only: the keeper knows how each replayed game ends. */
  rewindWallet: string | null;
  /** User-funded pools can be opened here. */
  pools: boolean;
  /** What opening a pool costs its creator up front (lamports), so the keeper's launch rent is never out of anyone else's pocket. */
  poolDepositLamports: number;
  explorerTx: (sig: string) => string;
  explorerAccount: (addr: string) => string;
}

/**
 * Next.js only puts a NEXT_PUBLIC_ value into browser code where the source names it in full, so
 * those can't be looked up by a computed key. The plain names are read on the server and by the
 * keeper: keep RPC addresses that contain an API key there.
 */
const env = (k: string): string | undefined =>
  typeof process !== "undefined" && process.env ? process.env[k] || undefined : undefined;
const PUBLIC = {
  devnetRpc: process.env.NEXT_PUBLIC_DEVNET_RPC || undefined,
  mainnetRpc: process.env.NEXT_PUBLIC_MAINNET_RPC || undefined,
  mainnetScoreFeed: process.env.NEXT_PUBLIC_MAINNET_SCOREFEED || undefined,
  mainnetKeeper: process.env.NEXT_PUBLIC_MAINNET_KEEPER || undefined,
  mainnetPools: process.env.NEXT_PUBLIC_MAINNET_POOLS || undefined,
};

function heliusMainnet(): string | undefined {
  const d = env("DEVNET_RPC");
  return d && /^https:\/\/devnet\.helius-rpc\.com\//.test(d) ? d.replace("://devnet.", "://mainnet.") : undefined;
}

export const PM_AMM_PROGRAM = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const SCOREFEED_DEVNET = "5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3";

const solscan = (cluster: Cluster) => ({
  tx: (s: string) => `https://solscan.io/tx/${s}${cluster === "devnet" ? "?cluster=devnet" : ""}`,
  acct: (a: string) => `https://solscan.io/account/${a}${cluster === "devnet" ? "?cluster=devnet" : ""}`,
});

export function getClusterConfig(cluster: Cluster): ClusterConfig {
  if (cluster === "mainnet") {
    const feed = PUBLIC.mainnetScoreFeed ?? env("MAINNET_SCOREFEED");
    const s = solscan("mainnet");
    return {
      cluster,
      label: "Mainnet",
      // The server and keeper use MAINNET_RPC, or the same Helius key as DEVNET_RPC, which covers both
      // clusters. Browsers call /api/rpc, which forwards to that RPC without showing its key; free public
      // RPCs refuse browsers or token balances. Subscriptions (confirmations) use PublicNode's websocket.
      rpc: typeof window !== "undefined"
        ? PUBLIC.mainnetRpc ?? `${window.location.origin}/api/rpc`
        : env("MAINNET_RPC") ?? heliusMainnet() ?? PUBLIC.mainnetRpc ?? "https://solana-rpc.publicnode.com",
      wsEndpoint: typeof window !== "undefined" && !PUBLIC.mainnetRpc ? "wss://solana-rpc.publicnode.com" : undefined,
      pmAmmProgram: PM_AMM_PROGRAM,
      usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      scoreFeedProgram: feed ?? SCOREFEED_DEVNET,
      scoreFeedCluster: feed ? "mainnet" : "devnet",
      realMoney: true,
      faucet: false,
      keeperLive: (PUBLIC.mainnetKeeper ?? env("MAINNET_KEEPER")) === "1",
      keeper: "76BmPkrYYyrPJrzX9adtn3p8dYbn1zf1TZUMVdXVnoiM",
      rewindWallet: null,
      // Player pools are on unless switched off with 0. The keeper still needs MAINNET_KEEPER=1 to run.
      pools: (PUBLIC.mainnetPools ?? env("MAINNET_POOLS") ?? "1") === "1",
      poolDepositLamports: 35_000_000,
      explorerTx: s.tx,
      explorerAccount: s.acct,
    };
  }
  const s = solscan("devnet");
  return {
    cluster,
    label: "Devnet",
    rpc: env("DEVNET_RPC") ?? PUBLIC.devnetRpc ?? "https://api.devnet.solana.com",
    pmAmmProgram: PM_AMM_PROGRAM,
    usdcMint: "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
    scoreFeedProgram: SCOREFEED_DEVNET,
    scoreFeedCluster: "devnet",
    realMoney: false,
    faucet: true,
    keeperLive: true,
    keeper: "3LpS3ZUAS1xuQxhLygtGgti6cB7uj4dQQrYnyjg3WuwB",
    rewindWallet: "8uUhVJAy1SbMzXFUncY7iCM56oZW5S3f3LQyytysP3tE",
    pools: true,
    poolDepositLamports: 0,
    explorerTx: s.tx,
    explorerAccount: s.acct,
  };
}

export const CLUSTERS: Cluster[] = ["devnet", "mainnet"];
