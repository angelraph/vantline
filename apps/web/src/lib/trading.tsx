"use client";
/**
 * One trading wallet for the whole app:
 *  - Devnet: a funded burner wallet by default (zero setup for judges), or a connected wallet.
 *  - Mainnet: connected wallets only (Phantom / Solflare). Burners are never used with real funds.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import { ConnectionProvider, WalletProvider, useAnchorWallet, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter, SolflareWalletAdapter } from "@solana/wallet-adapter-wallets";
import { getClusterConfig } from "@vantline/config";
import { useCluster } from "./cluster";

const devnetRpc = getClusterConfig("devnet").rpc;
import { useBurnerWallet } from "./useBurnerWallet";

export interface Trader {
  kind: "burner" | "wallet" | "none";
  publicKey: PublicKey | null;
  client: PmAmmClient | null;
  readClient: PmAmmClient;
  connection: Connection;
  balances: { sol: number; usdc: number } | null;
  status: "loading" | "funding" | "ready" | "error" | "disconnected";
  error: string | null;
  refresh: () => Promise<void>;
  /** Ask for test funds again (test wallet only). */
  retryFunding?: () => void;
  useBurner: boolean;
  setUseBurner: (b: boolean) => void;
}

const TraderCtx = createContext<Trader | null>(null);

function TraderInner({ children }: { children: ReactNode }) {
  const { cfg } = useCluster();
  const connection = useMemo(() => new Connection(cfg.rpc, { commitment: "confirmed", wsEndpoint: cfg.wsEndpoint }), [cfg.rpc, cfg.wsEndpoint]);
  const programId = useMemo(() => new PublicKey(cfg.pmAmmProgram), [cfg.pmAmmProgram]);
  const usdcMint = useMemo(() => new PublicKey(cfg.usdcMint), [cfg.usdcMint]);
  const readClient = useMemo(() => PmAmmClient.readOnly(connection, programId, usdcMint), [connection, programId, usdcMint]);

  const [useBurner, setUseBurner] = useState(true);
  const burnerAllowed = !cfg.realMoney && useBurner;
  // The test wallet is devnet only, so it keeps to devnet even while the switch shows mainnet.
  const burner = useBurnerWallet({ rpc: devnetRpc, storageKey: "vantline-burner" });
  const anchorWallet = useAnchorWallet();
  const { connected } = useWallet();

  const walletClient = useMemo(() => {
    if (!anchorWallet) return null;
    const provider = new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" });
    return PmAmmClient.fromProvider(provider, programId, usdcMint);
  }, [anchorWallet, connection, programId, usdcMint]);

  const [walletBal, setWalletBal] = useState<{ sol: number; usdc: number } | null>(null);
  const refreshWallet = useCallback(async () => {
    if (!anchorWallet) return setWalletBal(null);
    const owner = anchorWallet.publicKey;
    const [lamports, usdc] = await Promise.all([
      connection.getBalance(owner),
      connection.getTokenAccountBalance(getAssociatedTokenAddressSync(usdcMint, owner)).then((b) => Number(b.value.uiAmount ?? 0)).catch(() => 0),
    ]);
    setWalletBal({ sol: lamports / LAMPORTS_PER_SOL, usdc });
  }, [anchorWallet, connection, usdcMint]);
  useEffect(() => {
    refreshWallet().catch(() => {});
  }, [refreshWallet]);

  const value: Trader = useMemo(() => {
    const preferWallet = connected && walletClient && (!burnerAllowed || !useBurner);
    if (burnerAllowed && !preferWallet) {
      return {
        kind: "burner", publicKey: burner.publicKey, client: burner.client, readClient, connection,
        balances: burner.balances, status: burner.status, error: burner.error, refresh: burner.refresh, retryFunding: burner.retry,
        useBurner, setUseBurner,
      };
    }
    if (connected && walletClient && anchorWallet) {
      return {
        kind: "wallet", publicKey: anchorWallet.publicKey, client: walletClient, readClient, connection,
        balances: walletBal, status: "ready", error: null, refresh: refreshWallet, useBurner, setUseBurner,
      };
    }
    return {
      kind: "none", publicKey: null, client: null, readClient, connection, balances: null,
      status: "disconnected", error: null, refresh: async () => {}, useBurner, setUseBurner,
    };
  }, [burnerAllowed, connected, walletClient, anchorWallet, burner, readClient, connection, walletBal, refreshWallet, useBurner]);

  return <TraderCtx.Provider value={value}>{children}</TraderCtx.Provider>;
}

export function TradingProvider({ children }: { children: ReactNode }) {
  const { cfg } = useCluster();
  const wallets = useMemo(() => [new PhantomWalletAdapter(), new SolflareWalletAdapter()], []);
  return (
    <ConnectionProvider endpoint={cfg.rpc} config={{ commitment: "confirmed", wsEndpoint: cfg.wsEndpoint }} key={cfg.cluster}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <TraderInner>{children}</TraderInner>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

export function useTrader(): Trader {
  const t = useContext(TraderCtx);
  if (!t) throw new Error("useTrader outside TradingProvider");
  return t;
}
