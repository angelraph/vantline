"use client";
import { useEffect, useRef, useState } from "react";
import { useCluster } from "./cluster";
import type { GameView, HistoryItem } from "./types";

function usePoll<T>(url: string | null, ms: number): { data: T | null; error: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const urlRef = useRef(url);
  urlRef.current = url;
  useEffect(() => {
    if (!url) return;
    let stop = false;
    setData(null);
    const run = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(url, { cache: "no-store" });
        const j = await r.json();
        if (stop || urlRef.current !== url) return;
        if (!r.ok) throw new Error(j.error ?? r.statusText);
        setData(j);
        setError(null);
      } catch (e: any) {
        if (!stop) setError(e.message);
      }
    };
    run();
    const t = setInterval(run, ms);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [url, ms, nonce]);
  return { data, error, reload: () => setNonce((n) => n + 1) };
}

export function useGames() {
  const { cluster } = useCluster();
  return usePoll<{ games: GameView[]; ts: number }>(`/api/games?cluster=${cluster}`, 5000);
}

export function useGame(id: string) {
  const { cluster } = useCluster();
  return usePoll<{ game: GameView; history: HistoryItem[]; ts: number }>(`/api/game/${id}?cluster=${cluster}`, 4000);
}

export function useScores(date: string | null, sports = "nba,nfl") {
  const { cluster } = useCluster();
  const q = new URLSearchParams({ cluster, sports });
  if (date) q.set("date", date);
  return usePoll<{ games: GameView[]; ts: number }>(`/api/scores?${q}`, date ? 30_000 : 5000);
}

export function useStats() {
  const { cluster } = useCluster();
  return usePoll<import("./types").NetworkStats>(`/api/stats?cluster=${cluster}`, 20_000);
}
