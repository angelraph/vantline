"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCluster } from "./cluster";
import type { GameView, HistoryItem } from "./types";

/** Components polling the same address at the same moment share one request. */
const inflight = new Map<string, Promise<{ ok: boolean; statusText: string; j: any }>>();
function getJson(url: string) {
  let p = inflight.get(url);
  if (!p) {
    p = fetch(url, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, statusText: r.statusText, j: await r.json().catch(() => ({})) }))
      .finally(() => inflight.delete(url));
    inflight.set(url, p);
  }
  return p;
}

function usePoll<T>(url: string | null, ms: number): { data: T | null; error: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runRef = useRef<() => void>(() => {});
  const urlRef = useRef(url);
  urlRef.current = url;
  useEffect(() => {
    if (!url) return;
    let stop = false;
    setData(null);
    setError(null);
    let first = true;
    const run = async () => {
      // Skip background polls, but always make the first request so a page opened in a
      // background tab has data when it is shown.
      if (document.hidden && !first) return;
      first = false;
      try {
        const { j, ...r } = await getJson(url);
        if (stop || urlRef.current !== url) return;
        if (!r.ok) throw new Error(j.error ?? r.statusText);
        setData(j);
        setError(null);
      } catch (e: any) {
        if (!stop) setError(e.message);
      }
    };
    runRef.current = run;
    run();
    const t = setInterval(run, ms);
    const onVisible = () => { if (!document.hidden) run(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [url, ms]);
  // Refetch in place: clearing the data would unmount the page that asked for it.
  const reload = useCallback(() => runRef.current(), []);
  return { data, error, reload };
}

export function useGames() {
  const { cluster } = useCluster();
  return usePoll<{ games: GameView[]; ts: number }>(`/api/games?cluster=${cluster}`, 5000);
}

/** Today's games plus the past week, so finished bets stay visible and claimable. */
export function useRecentGames() {
  const { cluster } = useCluster();
  return usePoll<{ games: GameView[]; ts: number }>(`/api/games?recent=1&cluster=${cluster}`, 15_000);
}

export function useGame(id: string) {
  const { cluster } = useCluster();
  return usePoll<{ game: GameView; history: HistoryItem[]; ts: number }>(`/api/game/${id}?cluster=${cluster}`, 4000);
}

export function useScores(date: string | null, sports = "nba,nfl,soccer") {
  const { cluster } = useCluster();
  const q = new URLSearchParams({ cluster, sports });
  if (date) q.set("date", date);
  return usePoll<{ games: GameView[]; ts: number }>(`/api/scores?${q}`, date ? 30_000 : 5000);
}

export function useStats() {
  const { cluster } = useCluster();
  return usePoll<import("./types").NetworkStats>(`/api/stats?cluster=${cluster}`, 20_000);
}
