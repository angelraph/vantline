import { SOCCER_SPORTS, type Sport } from "@vantline/model";
import type { FeedGame, SourceId } from "./feeds/types";

/** Calendar date in US Eastern time (YYYYMMDD), which is how both scoreboards count days. */
export function etDate(ts: number): string {
  return new Date((ts - 5 * 3600) * 1000).toISOString().slice(0, 10).replace(/-/g, "");
}

const ACTIVE_MS: Record<SourceId, number> = { espn: 4000, cbs: 12_000 };
/** Pages loaded at the same time. */
const PARALLEL: Record<SourceId, number> = { espn: 4, cbs: 2 };
const IDLE_MS: Record<SourceId, number> = { espn: 60_000, cbs: 120_000 };

/**
 * Six competitions on two sites are too many pages to load every few seconds, so each page (one
 * league, one day) is read often only while it has a match under way or about to start.
 */
export class SoccerPoller {
  private nextAt = new Map<string, number>();
  private busy = new Set<string>();

  constructor(
    private source: SourceId,
    private get: (sport: Sport, ymd: string) => Promise<FeedGame[]>,
    private onGames: (g: FeedGame[]) => void,
    private log: (msg: string) => void,
    private sports: Sport[] = SOCCER_SPORTS,
    /** When ESPN has a kickoff time CBS pages can use it too. */
    private startOf: (key: string) => number | undefined = () => undefined,
  ) {}

  /** Pages due now: the longest overdue first, so one busy league can't hold up the others. */
  due(now = Date.now()): { sport: Sport; ymd: string }[] {
    const days = [etDate(now / 1000), etDate(now / 1000 + 86_400)];
    return days
      .flatMap((ymd) => this.sports.map((sport) => ({ sport, ymd })))
      .filter(({ sport, ymd }) => !this.busy.has(`${sport}:${ymd}`) && (this.nextAt.get(`${sport}:${ymd}`) ?? 0) <= now)
      .sort((a, b) => (this.nextAt.get(`${a.sport}:${a.ymd}`) ?? 0) - (this.nextAt.get(`${b.sport}:${b.ymd}`) ?? 0));
  }

  async poll(now = Date.now()): Promise<void> {
    const room = Math.max(0, PARALLEL[this.source] - this.busy.size);
    await Promise.all(this.due(now).slice(0, room).map((p) => this.one(p.sport, p.ymd)));
  }

  private async one(sport: Sport, ymd: string) {
    const id = `${sport}:${ymd}`;
    this.busy.add(id);
    let wait = IDLE_MS[this.source];
    try {
      const games = await this.get(sport, ymd);
      this.onGames(games);
      if (games.some((g) => this.active(g))) wait = ACTIVE_MS[this.source];
    } catch (e: any) {
      this.log(`${this.source} ${sport} ${ymd} failed: ${String(e?.message ?? e).split("\n")[0].trim()}`);
      wait = 15_000;
    } finally {
      this.busy.delete(id);
      this.nextAt.set(id, Date.now() + wait);
    }
  }

  private active(g: FeedGame, now = Date.now() / 1000): boolean {
    if (g.status === "live") return true;
    const start = g.startTs ?? this.startOf(g.key);
    if (g.status === "scheduled") return !!start && start - now < 15 * 60;
    return false;
  }
}
