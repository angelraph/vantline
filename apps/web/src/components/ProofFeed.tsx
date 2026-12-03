"use client";
import { useCluster } from "@/lib/cluster";
import { getClusterConfig } from "@vantline/config";
import type { GameView, HistoryItem } from "@/lib/types";
import { ago, pct, sourcesLabel } from "@/lib/format";

function periodLabel(p?: number) {
  if (!p) return "";
  return p <= 4 ? `Q${p}` : p === 5 ? "OT" : `${p - 4}OT`;
}
function clockLabel(ms?: number) {
  const s = Math.round((ms ?? 0) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Every on-chain record for this game, newest first, each linked to its transaction. */
export function ProofFeed({ g, history }: { g: GameView; history: HistoryItem[] }) {
  const { cfg } = useCluster();
  const proofCfg = getClusterConfig(cfg.scoreFeedCluster);
  const items = [...history].reverse();
  return (
    <div>
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h3 className="text-[13px] text-muted">Every verified score, newest first. Each row links to its Solana transaction.</h3>
        {g.gamePda && (
          <a href={proofCfg.explorerAccount(g.gamePda)} target="_blank" rel="noreferrer" className="text-[12px] font-semibold text-[#c4b0ff] hover:underline">
            ScoreFeed account ↗
          </a>
        )}
      </div>
      {items.length === 0 ? (
        <p className="px-5 py-8 text-[13px] text-muted">No on-chain updates yet. Each verified score lands here with its transaction.</p>
      ) : (
        <ul className="max-h-[480px] divide-y divide-line overflow-y-auto">
          {items.map((h) => (
            <li key={h.sig} className="toast-in flex items-start gap-3 px-5 py-3 text-[13px]">
              <span className="tabular w-14 shrink-0 text-[11px] text-muted">{h.kind === "score" ? `${periodLabel(h.period)} ${clockLabel(h.clockMs)}` : ""}</span>
              <div className="min-w-0 flex-1">
                {h.kind === "score" && (
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="tabular font-medium">{g.away} {h.awayScore} – {h.homeScore} {g.home}</span>
                    <span className="text-muted">fair {g.home} {pct(h.fairBps)}</span>
                    <span className={`text-[11px] ${(h.sources ?? 0) === 3 ? "text-up" : "text-muted"}`}>{sourcesLabel(h.sources ?? 0)}</span>
                  </div>
                )}
                {h.kind === "final" && <span className="font-medium">Final: {g.away} {h.awayScore} – {h.homeScore} {g.home} · both sources agree · 30-min challenge window opened</span>}
                {h.kind === "created" && <span className="text-muted">Game registered on ScoreFeed</span>}
                {h.kind === "market" && <span className="text-muted">pm-AMM market linked</span>}
                {h.kind === "other" && <span className="text-muted">Transaction</span>}
                {h.shield && (
                  <div className="mt-0.5 text-[12px] text-up">
                    Shield: pool {pct(h.shield.pb)} → {pct(h.shield.pa)}, captured ${(h.shield.cap / 1e6).toFixed(2)} for LPs
                  </div>
                )}
              </div>
              <a href={proofCfg.explorerTx(h.sig)} target="_blank" rel="noreferrer" className="shrink-0 text-[11px] text-muted hover:text-text">
                {h.ts ? ago(h.ts) : "tx"} ↗
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
