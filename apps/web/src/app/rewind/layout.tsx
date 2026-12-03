import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Rewind",
  description: "Trade the last eight minutes of a real NBA game, teams hidden, in a five-minute live market on Solana devnet.",
};

export default function RewindLayout({ children }: { children: React.ReactNode }) {
  return children;
}
