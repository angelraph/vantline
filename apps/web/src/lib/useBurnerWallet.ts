"use client";
/**
 * React hook: a funded devnet burner wallet + a signing pm-AMM client.
 *
 *   const { client, publicKey, balances, status, error, refresh } = useBurnerWallet();
 *   await client?.send.swap(market, "usdcToYes", 5_000_000, minOut);
 *   refresh();
 *
 * See burner.ts for the DEVNET-ONLY caveat.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Connection, Keypair } from "@solana/web3.js";
import type { PmAmmClient } from "@pm-amm/sdk";
import {
  DEVNET,
  type Balances,
  createBurnerClient,
  ensureFunded,
  exportBurner,
  getBalances,
  importBurner,
  loadOrCreateBurner,
  resetBurner,
} from "./burner";

export type BurnerStatus = "loading" | "funding" | "ready" | "error";

export function useBurnerWallet(opts: { storageKey?: string; rpc?: string } = {}) {
  const { storageKey, rpc = DEVNET.rpc } = opts;
  const connection = useMemo(() => new Connection(rpc, "confirmed"), [rpc]);
  const [keypair, setKeypair] = useState<Keypair | null>(null);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [status, setStatus] = useState<BurnerStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  // localStorage only exists in the browser: create/load after mount (SSR-safe).
  useEffect(() => setKeypair(loadOrCreateBurner(storageKey)), [storageKey]);

  const client: PmAmmClient | null = useMemo(
    () => (keypair ? createBurnerClient(connection, keypair) : null),
    [connection, keypair],
  );

  // Fund on first load (and whenever the wallet changes), if it is low.
  useEffect(() => {
    if (!keypair) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setStatus("funding");
    const attempt = (n: number) =>
      ensureFunded(connection, keypair.publicKey)
        .then(({ balances, fund }) => {
          if (cancelled) return;
          setBalances(balances);
          const noSol = balances.sol === 0;
          if (fund && (noSol || balances.usdc === 0)) {
            setError(noSol ? "the devnet faucets have no SOL for fees right now" : fund.funded ? "the test USDC has not arrived yet" : fund.reason);
            setStatus("error");
            timer = setTimeout(() => attempt(n + 1), Math.min(120_000, 30_000 * n));
          } else {
            setError(null);
            setStatus("ready");
          }
        })
        .catch(() => {
          // The RPC refused to answer (usually a rate limit): try again instead of hanging on "funding".
          if (cancelled) return;
          setError("Solana devnet is busy, retrying");
          setStatus("error");
          timer = setTimeout(() => attempt(n + 1), Math.min(60_000, 5000 * n));
        });
    attempt(1);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [connection, keypair, tries]);

  /** Ask the faucets again now. */
  const retry = useCallback(() => setTries((n) => n + 1), []);

  /** Re-read balances (call after a trade). */
  const refresh = useCallback(async () => {
    if (!keypair) return;
    // Keep the last known balances if the RPC is busy.
    const b = await getBalances(connection, keypair.publicKey).catch(() => null);
    if (b) setBalances(b);
  }, [connection, keypair]);

  // Keypair.publicKey is a getter that returns a NEW PublicKey on every access:
  // returning it raw would re-run every effect that depends on it on every
  // render (an endless RPC loop). Memoize it on the keypair.
  const publicKey = useMemo(() => keypair?.publicKey ?? null, [keypair]);

  return {
    publicKey,
    client,
    connection,
    balances,
    status,
    error,
    refresh,
    retry,
    /** Base58 secret, e.g. for a "copy my wallet" button. */
    exportKey: () => exportBurner(storageKey),
    /** Switch to an exported wallet (e.g. the same user on another device). */
    importKey: (secret: string) => setKeypair(importBurner(secret, storageKey)),
    /** Drop this wallet and start over with a new, freshly funded one. */
    reset: () => {
      resetBurner(storageKey);
      setKeypair(loadOrCreateBurner(storageKey));
    },
  };
}
