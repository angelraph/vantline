"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getClusterConfig, type Cluster, type ClusterConfig } from "@vantline/config";

const KEY = "vantline-cluster";

interface Ctx {
  cluster: Cluster;
  cfg: ClusterConfig;
  setCluster: (c: Cluster) => void;
}

const ClusterCtx = createContext<Ctx | null>(null);

export function ClusterProvider({ children }: { children: ReactNode }) {
  const [cluster, setClusterState] = useState<Cluster>("devnet");

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("cluster");
    const saved = (q ?? localStorage.getItem(KEY)) as Cluster | null;
    if (saved === "devnet" || saved === "mainnet") setClusterState(saved);
  }, []);

  const setCluster = useCallback((c: Cluster) => {
    localStorage.setItem(KEY, c);
    setClusterState(c);
  }, []);

  const value = useMemo(() => ({ cluster, cfg: getClusterConfig(cluster), setCluster }), [cluster, setCluster]);
  return <ClusterCtx.Provider value={value}>{children}</ClusterCtx.Provider>;
}

export function useCluster(): Ctx {
  const c = useContext(ClusterCtx);
  if (!c) throw new Error("useCluster outside ClusterProvider");
  return c;
}
