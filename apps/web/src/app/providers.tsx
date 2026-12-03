"use client";
import "@solana/wallet-adapter-react-ui/styles.css";
import type { ReactNode } from "react";
import { ClusterProvider } from "@/lib/cluster";
import { TradingProvider } from "@/lib/trading";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ClusterProvider>
      <TradingProvider>{children}</TradingProvider>
    </ClusterProvider>
  );
}
