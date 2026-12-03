import { getClusterConfig } from "@vantline/config";

/** Follows the mainnet switch, so the help text never says something the site doesn't do. */
export const MAINNET_STATUS = getClusterConfig("mainnet").pools
  ? "On mainnet you can open and join player pools with real USDC from your own wallet."
  : "Mainnet uses real USDC from your own wallet. Player pools are built for it and open there next.";

export const pct = (bps: number | undefined, d = 0) => (bps === undefined ? "—" : `${(bps / 100).toFixed(d)}%`);
export const usd = (n: number, d = 2) => `$${n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })}`;
export const short = (s: string, n = 4) => `${s.slice(0, n)}…${s.slice(-n)}`;

export function tipoff(ts: number) {
  return new Date(ts * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function ago(ts: number) {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
}

export const SOURCE_NAMES: Record<number, string> = { 1: "ESPN", 2: "CBS" };

export function sourcesLabel(bitmap: number) {
  const names = Object.entries(SOURCE_NAMES)
    .filter(([b]) => bitmap & Number(b))
    .map(([, n]) => n);
  return names.join(" + ") || "—";
}
