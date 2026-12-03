import { canTie } from "@vantline/model";
import { SOURCE_BIT, type FeedGame, type SourceId } from "./feeds/types";

/**
 * Multi-source score consensus.
 *
 * - `fast`: the most advanced observation across sources. Drives the score shield
 *   (repricing must beat snipers, who watch the fastest feed).
 * - `sources`: bitmap of providers whose latest observation shows the same score as `fast`.
 *   Recorded on-chain with every update, so anyone can see which updates were corroborated.
 * - `final`: set only when >= finalQuorum providers report the game final with identical scores.
 */
export interface Consensus {
  key: string;
  fast: FeedGame;
  sources: number;
  agreeing: SourceId[];
  final: { homeScore: number; awayScore: number; sources: number } | null;
  /** Providers that disagree on a FINAL score (needs a human / correction window). */
  finalConflict: boolean;
}

function progress(g: FeedGame): number {
  // total points dominate; then period; then clock running down.
  return (g.homeScore + g.awayScore) * 1e6 + g.period * 1e4 + (10_000 - Math.min(g.clockSecs, 9_999));
}

export class ConsensusBook {
  private latest = new Map<string, Map<SourceId, FeedGame>>();

  constructor(private finalQuorum = 2, private maxAgeMs = 120_000) {}

  ingest(games: FeedGame[]): void {
    for (const g of games) {
      let m = this.latest.get(g.key);
      if (!m) this.latest.set(g.key, (m = new Map()));
      m.set(g.source, g);
    }
  }

  keys(): string[] {
    return [...this.latest.keys()];
  }

  /** Any observation with ESPN metadata (provider id, start, spread). */
  meta(key: string): FeedGame | undefined {
    return this.latest.get(key)?.get("espn");
  }

  get(key: string, now = Date.now()): Consensus | null {
    const m = this.latest.get(key);
    if (!m) return null;
    const obs = [...m.values()].filter((g) => now - g.seenAt <= this.maxAgeMs);
    if (obs.length === 0) return null;

    const finals = obs.filter((g) => g.status === "final");
    let final: Consensus["final"] = null;
    let finalConflict = false;
    if (finals.length >= this.finalQuorum) {
      const a = finals[0];
      const same = finals.every((g) => g.homeScore === a.homeScore && g.awayScore === a.awayScore);
      if (same && (a.homeScore !== a.awayScore || canTie(a.sport))) {
        final = { homeScore: a.homeScore, awayScore: a.awayScore, sources: finals.reduce((b, g) => b | SOURCE_BIT[g.source], 0) };
      } else finalConflict = true;
    }

    const live = obs.filter((g) => g.status !== "cancelled");
    if (live.length === 0) {
      const c = obs[0];
      return { key, fast: c, sources: SOURCE_BIT[c.source], agreeing: [c.source], final: null, finalConflict: false };
    }
    // A started game without a readable period (a delay, or a status we can't parse) would price as
    // if the whole game were left, so it only counts towards agreement.
    const usable = live.filter((g) => !(g.status === "live" && g.period <= 0));
    const fast = (usable.length ? usable : live).reduce((best, g) => (progress(g) > progress(best) ? g : best));
    const agreeing = live.filter((g) => g.homeScore === fast.homeScore && g.awayScore === fast.awayScore).map((g) => g.source);
    const sources = agreeing.reduce((b, s) => b | SOURCE_BIT[s], 0);
    return { key, fast, sources, agreeing, final, finalConflict };
  }
}
