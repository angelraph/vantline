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
  explorerTx: (sig: string) => string;
  explorerAccount: (addr: string) => string;
}

const env = (k: string): string | undefined =>
  typeof process !== "undefined" && process.env ? process.env[k] : undefined;

export const PM_AMM_PROGRAM = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const SCOREFEED_DEVNET = "5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3";

const solscan = (cluster: Cluster) => ({
  tx: (s: string) => `https://solscan.io/tx/${s}${cluster === "devnet" ? "?cluster=devnet" : ""}`,
  acct: (a: string) => `https://solscan.io/account/${a}${cluster === "devnet" ? "?cluster=devnet" : ""}`,
});

export function getClusterConfig(cluster: Cluster): ClusterConfig {
  if (cluster === "mainnet") {
    const feed = env("NEXT_PUBLIC_MAINNET_SCOREFEED") ?? env("MAINNET_SCOREFEED");
    const s = solscan("mainnet");
    return {
      cluster,
      label: "Mainnet",
      rpc: env("NEXT_PUBLIC_MAINNET_RPC") ?? env("MAINNET_RPC") ?? "https://api.mainnet-beta.solana.com",
      pmAmmProgram: PM_AMM_PROGRAM,
      usdcMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      scoreFeedProgram: feed ?? SCOREFEED_DEVNET,
      scoreFeedCluster: feed ? "mainnet" : "devnet",
      realMoney: true,
      faucet: false,
      keeperLive: (env("NEXT_PUBLIC_MAINNET_KEEPER") ?? env("MAINNET_KEEPER")) === "1",
      explorerTx: s.tx,
      explorerAccount: s.acct,
    };
  }
  const s = solscan("devnet");
  return {
    cluster,
    label: "Devnet",
    rpc: env("NEXT_PUBLIC_DEVNET_RPC") ?? env("DEVNET_RPC") ?? "https://api.devnet.solana.com",
    pmAmmProgram: PM_AMM_PROGRAM,
    usdcMint: "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
    scoreFeedProgram: SCOREFEED_DEVNET,
    scoreFeedCluster: "devnet",
    realMoney: false,
    faucet: true,
    keeperLive: true,
    explorerTx: s.tx,
    explorerAccount: s.acct,
  };
}

export const CLUSTERS: Cluster[] = ["devnet", "mainnet"];
