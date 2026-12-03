import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { homeWinProb, isSoccer, planRebalanceFromPrice, pregameHomeProb, secondsRemaining, toSeedBps, type Sport } from "@vantline/model";
import type { Chain } from "./chain";
import { STATUS } from "./chain";
import type { ConsensusBook, Consensus } from "./consensus";
import type { FeedGame } from "./feeds/types";
import { marketState, minOutput, quoteSwap } from "./pm-amm-helpers";

/** YES pays only for "home": a draw settles the market to NO. */
export type Outcome = "home" | "away" | "draw";
const outcome = (home: number, away: number): Outcome => (home > away ? "home" : home < away ? "away" : "draw");

/** Soccer prices drift with the clock even when nobody scores: refresh after this much (bps). */
const DRIFT_BPS = 200;

/** Persistent per-game keeper state (also read by the web app's API). */
export interface GameRecord {
  key: string;
  gameId: string;
  sport: Sport;
  home: string;
  away: string;
  startTs: number;
  homeSpread: number;
  /** Soccer: expected goals in the match when the market opened. */
  total?: number;
  gamePda?: string;
  market?: string;
  marketEndTs?: number;
  /** Steps still to do after the market was created (absent once everything is done). */
  setup?: { linked?: boolean; yes?: boolean; no?: boolean };
  /** A market creation was sent at least once. */
  openTried?: boolean;
  seq: number;
  lastHome: number;
  lastAway: number;
  lastPeriod: number;
  lastFairBps: number;
  status: "scheduled" | "live" | "final" | "resolved" | "cancelled";
  finalTs?: number;
  winner?: Outcome;
  /** Value captured by the score shield, USDC (6dp raw units). */
  lvrCaptured: number;
  rebalances: number;
}

export interface EngineOptions {
  dataDir: string;
  /** Liquidity per market (USDC, human units). */
  liquidityUsdc: number;
  /** USDC per side used to seed the keeper's YES/NO shield inventory (human units). */
  inventoryUsdc: number;
  /** Per-sport override of the two amounts above. */
  sizeBySport?: Partial<Record<Sport, { liquidityUsdc: number; inventoryUsdc: number }>>;
  /** Create markets this many seconds before tip-off. */
  leadSecs: number;
  /** Per-sport override of leadSecs (e.g. open NFL markets a day ahead). */
  leadSecsBySport?: Partial<Record<Sport, number>>;
  /** Market lifetime after tip-off (pm-AMM resolves only after endTs). */
  marketSecsAfterStart: number;
  /** Per-sport override of marketSecsAfterStart. */
  marketSecsBySport?: Partial<Record<Sport, number>>;
  /** Final-score challenge window (must match the program constant). */
  challengeSecs: number;
  dryRun: boolean;
  log: (msg: string, extra?: Record<string, unknown>) => void;
  /**
   * Spend guards (used on mainnet, where each market locks about 0.028 SOL of rent that is
   * never returned). Unset = no limit.
   */
  limits?: {
    /** Only open markets for games matching one of these: ESPN game id or "AWAY@HOME". */
    games?: string[];
    /** Most markets this keeper will ever open on this cluster. */
    maxMarkets?: number;
    /** Keep at least this much SOL (lamports) after paying market rent. */
    minSolLamports?: number;
  };
}

/** SOL locked as rent when a pm-AMM market is created (measured on devnet, same on mainnet). */
export const MARKET_RENT_LAMPORTS = 27_800_000;

/** Games handled at the same time. More would trip public RPC rate limits. */
const MAX_PARALLEL = 4;

export class Engine {
  private games: Record<string, GameRecord> = {};
  private stateFile: string;
  private eventsFile: string;
  private busy = new Set<string>();

  constructor(private chain: Chain, private book: ConsensusBook, private opt: EngineOptions) {
    mkdirSync(opt.dataDir, { recursive: true });
    this.stateFile = join(opt.dataDir, `games-${chain.cfg.cluster}.json`);
    this.eventsFile = join(opt.dataDir, `events-${chain.cfg.cluster}.jsonl`);
    this.games = this.load();
  }

  private said = new Set<string>();
  /** Log a message once per key (skip notices would otherwise repeat every tick). */
  private once(key: string, msg: string) {
    if (this.said.has(key)) return;
    this.said.add(key);
    this.opt.log(msg);
  }

  private load(): Record<string, GameRecord> {
    const files = [this.stateFile, `${this.stateFile}.bak`].filter((x) => existsSync(x));
    for (const file of files) {
      try {
        return JSON.parse(readFileSync(file, "utf8"));
      } catch {
        this.opt.log(`state file ${file} is unreadable`);
      }
    }
    // Starting empty here would open a second market for every game.
    if (files.length) throw new Error("no readable keeper state; restore the games file before starting");
    return {};
  }

  /** Write to a side file and swap it in, so a crash mid-write can't leave half a file. */
  private save() {
    const tmp = `${this.stateFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.games, null, 2));
    try {
      if (existsSync(this.stateFile)) copyFileSync(this.stateFile, `${this.stateFile}.bak`);
      renameSync(tmp, this.stateFile);
    } catch {
      // Windows refuses the swap while another process has the file open.
      writeFileSync(this.stateFile, JSON.stringify(this.games, null, 2));
    }
  }

  private event(type: string, g: GameRecord, extra: Record<string, unknown> = {}) {
    const e = { type, ts: Math.floor(Date.now() / 1000), key: g.key, gameId: g.gameId, market: g.market, ...extra };
    appendFileSync(this.eventsFile, JSON.stringify(e) + "\n");
    this.opt.log(`${type} ${g.away}@${g.home}`, extra);
  }

  /** One pass over every known game. Safe to call repeatedly. */
  private backoff = new Map<string, number>();
  private failures = new Map<string, number>();

  async tick(now = Math.floor(Date.now() / 1000)): Promise<void> {
    // Saved games stay in the list after the feeds move on to the next day, so they still settle.
    const keys = [...new Set([...this.book.keys(), ...this.unsettled().map((g) => g.key)])];
    const live = (k: string) => (this.games[k]?.status === "live" ? 0 : 1);
    keys.sort((a, b) => live(a) - live(b));
    let i = 0;
    const worker = async () => {
      while (i < keys.length && this.busy.size < MAX_PARALLEL) await this.run(keys[i++], now);
    };
    await Promise.all(Array.from({ length: MAX_PARALLEL }, worker));
  }

  /** Games with a market that hasn't settled yet. */
  private unsettled(): GameRecord[] {
    return Object.values(this.games).filter((g) => g.market && g.status !== "resolved");
  }

  /** Unsettled games that should be under way or over but are missing from the feeds' current pages. */
  missingDates(now = Math.floor(Date.now() / 1000)): { sport: Sport; ymd: string }[] {
    const out = new Map<string, { sport: Sport; ymd: string }>();
    for (const g of this.unsettled()) {
      if (g.status === "final" || now < g.startTs || this.book.get(g.key)) continue;
      const [sport, ymd] = g.key.split(":");
      out.set(`${sport}:${ymd}`, { sport: sport as Sport, ymd });
    }
    return [...out.values()];
  }

  private async run(key: string, now: number): Promise<void> {
    if (this.busy.has(key) || (this.backoff.get(key) ?? 0) > Date.now()) return;
    this.busy.add(key);
    try {
      await this.step(key, now);
      this.failures.delete(key);
    } catch (e: any) {
      const g = this.games[key];
      // A transaction can land after the process that sent it stopped waiting, leaving the saved
      // state behind the chain. Resync from the game account and retry on the next tick.
      if (g && this.chain.feedProgram && /BadSequence|GameClosed/.test(JSON.stringify(e?.logs ?? "") + String(e?.message ?? ""))) {
        const acct = await this.chain.fetchGame(BigInt(g.gameId)).catch(() => null);
        if (acct && this.resync(g, acct)) return;
      }
      // Back off so retries don't flood the RPC: 30s, 60s, ... up to 5 min. A live game only waits
      // a few seconds, because its pool sits at a stale price until the update lands.
      const n = (this.failures.get(key) ?? 0) + 1;
      this.failures.set(key, n);
      const wait = g?.status === "live" ? Math.min(15, 3 * n) : Math.min(300, 30 * n);
      this.backoff.set(key, Date.now() + wait * 1000);
      this.opt.log(`error ${key} (retry in ${wait}s): ${String(e?.message ?? e).split(/\r?\n/)[0]}`, { logs: e?.logs?.slice?.(-4) });
    } finally {
      this.busy.delete(key);
    }
  }

  /** Copy what the chain already knows into the saved record. False if there was nothing to learn. */
  private resync(g: GameRecord, acct: any): boolean {
    if (Number(acct.status) === STATUS.final && g.status !== "final") {
      g.seq = Number(acct.seq);
      g.lastHome = Number(acct.homeScore);
      g.lastAway = Number(acct.awayScore);
      g.status = "final";
      g.finalTs = Number(acct.finalTs);
      g.winner = outcome(g.lastHome, g.lastAway);
      g.lastFairBps = g.winner === "home" ? 10_000 : 0;
    } else if (g.seq !== Number(acct.seq)) {
      g.seq = Number(acct.seq);
    } else return false;
    this.save();
    this.opt.log(`resynced ${g.key} to seq ${g.seq} (${g.status})`);
    return true;
  }

  private async step(key: string, now: number) {
    const c = this.book.get(key);
    const meta = this.book.meta(key);
    let g = this.games[key];
    if (g?.status === "resolved") return;

    // Settlement needs only the recorded final, so it goes ahead even when the feeds are down.
    if (g?.status === "final") {
      if (g.market && g.finalTs && g.marketEndTs && now >= g.finalTs + this.opt.challengeSecs && now >= g.marketEndTs) {
        if (c?.final && outcome(c.final.homeScore, c.final.awayScore) !== g.winner) {
          this.once(`winner:${key}`, `${key}: feeds now disagree with the recorded winner, not settling`);
          return;
        }
        await this.resolve(g);
      }
      return;
    }
    if (!c || !meta?.providerId || !meta.startTs) return;

    if (!g) {
      if (meta.status !== "scheduled" && meta.status !== "live") return; // only track games we saw before they ended
      g = this.games[key] = {
        key, gameId: meta.providerId, sport: meta.sport, home: meta.home, away: meta.away,
        startTs: meta.startTs, homeSpread: meta.homeSpread ?? 0, total: meta.total, seq: 0, lastHome: 0, lastAway: 0,
        lastPeriod: 0, lastFairBps: toSeedBps(pregameHomeProb(meta.sport, meta.homeSpread ?? 0, meta.total)),
        status: "scheduled", lvrCaptured: 0, rebalances: 0,
      };
      this.save();
    }
    if (g.status === "cancelled") {
      // Postponed and suspended games can come back.
      if (c.fast.status === "cancelled") return;
      g.status = "scheduled";
      this.save();
      this.event("reinstated", g);
    }
    if (meta.homeSpread !== undefined && g.status === "scheduled" && !g.market) {
      g.homeSpread = meta.homeSpread;
      g.total = meta.total;
    }

    // 1. Market + on-chain game, shortly before tip-off (or immediately if already live).
    const lead = this.opt.leadSecsBySport?.[g.sport] ?? this.opt.leadSecs;
    // A soccer match CBS doesn't list under the same teams could never reach its final quorum, and
    // one without odds would open at a guess, so those stay closed.
    const eligible = !isSoccer(g.sport) || (c.agreeing.length >= 2 && (!!g.openTried || meta.homeSpread !== undefined));
    if (!g.market && eligible && now >= g.startTs - lead && c.fast.status !== "final") {
      await this.openMarket(g, now);
    }
    if (!g.market) return;
    if (g.setup) await this.finishSetup(g);

    // 2. Final score: needs final quorum (both sources).
    if (c.finalConflict) this.once(`conflict:${key}`, `${key}: sources disagree on the final score, waiting`);
    if (c.final) {
      await this.finalize(g, c);
      return;
    }
    if (c.fast.status === "cancelled") {
      g.status = "cancelled";
      this.save();
      this.event("cancelled", g);
      return;
    }

    // 3. Live score change -> post + shield rebalance in ONE transaction.
    if (c.fast.status === "live" && c.fast.period > 0) {
      const f = c.fast;
      const changed = f.homeScore !== g.lastHome || f.awayScore !== g.lastAway || f.period !== g.lastPeriod || (isSoccer(g.sport) && Math.abs(this.fair(g, f) * 10_000 - g.lastFairBps) >= DRIFT_BPS);
      // The program rejects a period that goes backwards, so wait for the feed to catch up.
      if (changed && f.period >= g.lastPeriod) await this.onScore(g, c, now);
    }
  }

  private fair(g: GameRecord, f: FeedGame): number {
    return homeWinProb({
      sport: g.sport, homeScore: f.homeScore, awayScore: f.awayScore, homeSpread: g.homeSpread, total: g.total,
      secsLeft: secondsRemaining(g.sport, f.period, f.clockSecs),
    });
  }

  private size(sport: Sport) {
    return this.opt.sizeBySport?.[sport] ?? this.opt;
  }

  private async openMarket(g: GameRecord, now: number) {
    const chain = this.chain;
    const seedBps = toSeedBps(pregameHomeProb(g.sport, g.homeSpread, g.total));
    const endTs = Math.max(g.startTs + (this.opt.marketSecsBySport?.[g.sport] ?? this.opt.marketSecsAfterStart), now + 600);
    const date = new Date(g.startTs * 1000 - 5 * 3600_000).toISOString().slice(5, 10).replace("-", "/");
    const name = `${g.home} beats ${g.away}? ${g.sport.toUpperCase()} ${date}`.slice(0, 64);
    const lim = this.opt.limits;
    if (lim) {
      const matchup = `${g.away}@${g.home}`;
      if (lim.games && !lim.games.some((x) => x === g.gameId || x.toUpperCase() === matchup)) return;
      const opened = Object.values(this.games).filter((x) => x.market).length;
      if (lim.maxMarkets !== undefined && opened >= lim.maxMarkets) {
        this.once(`cap:${g.key}`, `skip ${matchup}: market cap of ${lim.maxMarkets} reached`);
        return;
      }
      if (lim.minSolLamports !== undefined) {
        const sol = await chain.connection.getBalance(chain.keeper.publicKey);
        if (sol < MARKET_RENT_LAMPORTS + lim.minSolLamports) {
          this.once(`sol:${g.key}`, `skip ${matchup}: ${(sol / 1e9).toFixed(4)} SOL is below rent + reserve (${((MARKET_RENT_LAMPORTS + lim.minSolLamports) / 1e9).toFixed(4)})`);
          return;
        }
      }
    }
    if (this.opt.dryRun) {
      this.opt.log(`[dry] open market ${name} seed=${seedBps}`);
      return;
    }
    const size = this.size(g.sport);
    const need = (size.liquidityUsdc + 2 * size.inventoryUsdc) * 1_000_000;
    if ((await chain.usdcBalance()) < need) {
      this.once(`usdc:${g.key}`, `waiting to open ${g.away}@${g.home}: needs ${need / 1e6} USDC`);
      this.backoff.set(g.key, Date.now() + 60_000);
      return;
    }
    if (chain.feedProgram) {
      g.gamePda = (await chain.initGame({ gameId: BigInt(g.gameId), sport: g.sport, home: g.home, away: g.away, startTs: g.startTs, homeSpread: g.homeSpread })).toBase58();
    }
    // After a failed attempt the market may exist anyway (confirmation lost). Adopt it, don't pay twice.
    const found = g.openTried ? await chain.findOwnMarket(name) : null;
    if (found) {
      g.market = found.market;
      g.marketEndTs = found.endTs;
    } else {
      g.openTried = true;
      this.save();
      const res = await chain.pm.send.createMarket({ name, durationSecs: endTs - now, initialPriceBps: seedBps, depositUsdc: size.liquidityUsdc });
      g.market = res.marketPda;
      g.marketEndTs = endTs;
      this.event("market_opened", g, { name, seedBps, endTs, sig: res.signature, liquidityUsdc: size.liquidityUsdc });
    }
    g.lastFairBps = seedBps;
    g.setup = {};
    this.save();
  }

  /** Link the market to its score account and stock the shield. Picks up where a failed try stopped. */
  private async finishSetup(g: GameRecord) {
    const chain = this.chain;
    const market = new PublicKey(g.market!);
    const s = g.setup!;
    if (chain.feedProgram && !s.linked) {
      const sig = await chain.send([await chain.ixSetMarket(BigInt(g.gameId), market)]);
      s.linked = true;
      this.save();
      this.event("market_linked", g, { sig });
    }
    // Seed the shield's YES/NO inventory (keeper is market creator: half the 2% fee comes back).
    const { inventoryUsdc } = this.size(g.sport);
    if (inventoryUsdc > 0) {
      const p = g.lastFairBps / 10_000;
      const total = inventoryUsdc * 2 * 1_000_000;
      const bal = await chain.outcomeBalances(market);
      for (const [side, dir, share] of [["yes", "usdcToYes", p], ["no", "usdcToNo", 1 - p]] as const) {
        if (s[side]) continue;
        const m = await chain.pm.fetchMarket(market);
        if (!m || marketState(m).expired) break;
        if (bal[side] === 0) {
          const amt = Math.round(total * share);
          const sig = await chain.pm.send.swap(market, dir, amt, minOutput(quoteSwap(m, dir, amt), 300));
          this.event("inventory_seeded", g, { dir, amt, sig });
        }
        s[side] = true;
        this.save();
      }
    }
    delete g.setup;
    this.save();
  }

  private async onScore(g: GameRecord, c: Consensus, now: number) {
    const chain = this.chain;
    const f = c.fast;
    const fair = this.fair(g, f);
    const fairBps = Math.round(fair * 10_000);
    const market = new PublicKey(g.market!);
    const ixs: TransactionInstruction[] = [];
    const seq = g.seq + 1;

    const upd = { seq, status: STATUS.live, period: f.period, clockMs: Math.round(f.clockSecs * 1000), homeScore: f.homeScore, awayScore: f.awayScore, fairBps, sources: c.sources };
    if (chain.feedProgram) ixs.push(await chain.ixPostUpdate(BigInt(g.gameId), upd));
    // Compact record of the update (and shield, below) in one memo. Readers get the full game
    // history from getSignaturesForAddress alone, without fetching every transaction.
    const memo: Record<string, unknown> = { v: 2, g: g.gameId, seq, p: f.period, c: upd.clockMs, h: f.homeScore, a: f.awayScore, f: fairBps, src: c.sources };

    // Shield: move the pool to fair value with a fee-free YES<->NO swap from keeper inventory.
    let plan: ReturnType<typeof planRebalanceFromPrice> | null = null;
    let wanted = false;
    const m = await chain.pm.fetchMarket(market);
    if (m && !m.resolved) {
      const s = marketState(m, now);
      if (!s.expired) {
        const bal = await chain.outcomeBalances(market);
        const p = planRebalanceFromPrice(s.price, s.lEff, fair, { minMove: 0.004 });
        wanted = p.direction !== "none";
        const maxIn = p.direction === "noToYes" ? bal.no : bal.yes;
        plan = p.direction === "none" ? p : planRebalanceFromPrice(s.price, s.lEff, fair, { minMove: 0.004, maxIn: maxIn * 0.98 });
        if (plan.direction !== "none" && plan.amountIn >= 10_000) {
          const amountIn = Math.floor(plan.amountIn);
          const q = quoteSwap(m, plan.direction, amountIn);
          ixs.push(...(await chain.ixEnsureOutcomeAtas(market)));
          ixs.push(await chain.pm.ix.swap({ signer: chain.keeper.publicKey, market, direction: plan.direction, amountIn, minOutput: minOutput(q, 150), creatorAuthority: m.authority }));
          // Auditable shield record in the same tx: anyone can recompute LVR recaptured from chain.
          Object.assign(memo, { shield: 1, dir: plan.direction, in: amountIn, pb: Math.round(plan.priceBefore * 1e4), pa: Math.round(plan.priceAfter * 1e4), fair: fairBps, cap: Math.round(plan.capturedValue) });
        } else plan = null;
      }
    }
    ixs.push(chain.ixMemo(memo));

    if (this.opt.dryRun) {
      this.opt.log(`[dry] score ${g.away} ${f.awayScore} @ ${g.home} ${f.homeScore} P${f.period} fair=${fairBps}`, { plan });
      return;
    }
    const sig = await chain.send(ixs, [], plan ? 1_000_000 : 200_000);
    g.seq = seq;
    g.lastHome = f.homeScore;
    g.lastAway = f.awayScore;
    g.lastPeriod = f.period;
    g.lastFairBps = fairBps;
    g.status = "live";
    if (plan) {
      g.lvrCaptured += Math.max(0, plan.capturedValue);
      g.rebalances += 1;
    }
    this.save();
    // Also when the shield was skipped for lack of inventory: that is when a top-up matters most.
    if (wanted) await this.topUpInventory(g, market).catch((e) => this.opt.log(`top-up ${g.key}: ${String(e?.message ?? e).split(/\r?\n/)[0]}`));
    this.event("score", g, {
      sig, seq, period: f.period, clock: f.clockSecs, home: f.homeScore, away: f.awayScore, fairBps, sources: c.sources,
      shield: plan ? { dir: plan.direction, amountIn: plan.amountIn, before: plan.priceBefore, after: plan.priceAfter, captured: plan.capturedValue } : null,
    });
  }

  private async finalize(g: GameRecord, c: Consensus) {
    const chain = this.chain;
    const fin = c.final!;
    const seq = g.seq + 1;
    if (this.opt.dryRun) return this.opt.log(`[dry] final ${g.away} ${fin.awayScore} @ ${g.home} ${fin.homeScore}`);
    const memo = chain.ixMemo({ v: 2, g: g.gameId, seq, final: 1, h: fin.homeScore, a: fin.awayScore, src: fin.sources });
    const ixs = chain.feedProgram
      ? [await chain.ixFinalize(BigInt(g.gameId), { seq, homeScore: fin.homeScore, awayScore: fin.awayScore, sources: fin.sources }), memo]
      : [memo];
    const sig = await chain.send(ixs);
    g.seq = seq;
    g.lastHome = fin.homeScore;
    g.lastAway = fin.awayScore;
    g.status = "final";
    g.finalTs = Math.floor(Date.now() / 1000);
    g.winner = outcome(fin.homeScore, fin.awayScore);
    g.lastFairBps = g.winner === "home" ? 10_000 : 0;
    this.save();
    this.event("final", g, { sig, home: fin.homeScore, away: fin.awayScore, sources: fin.sources, settlesAt: g.finalTs + this.opt.challengeSecs });
  }

  private async resolve(g: GameRecord) {
    if (this.opt.dryRun) return;
    const market = new PublicKey(g.market!);
    const m = await this.chain.pm.fetchMarket(market);
    if (m?.resolved) {
      // The resolve landed but its confirmation was lost: the funds still need collecting.
      g.status = "resolved";
      this.save();
      await this.recycle(g, market);
      return;
    }
    const sig = await this.chain.pm.send.resolveMarket(market, g.winner === "home" ? "yes" : "no");
    g.status = "resolved";
    this.save();
    this.event("resolved", g, { sig, winner: g.winner });
    await this.recycle(g, market);
  }

  /**
   * Keep both sides of the shield inventory stocked. Buying YES and NO in proportion to the
   * current price leaves the pool price roughly where it is (net cost ~1%: half the fee
   * comes back to the keeper as market creator).
   */
  private async topUpInventory(g: GameRecord, market: PublicKey) {
    const chain = this.chain;
    const bal = await chain.outcomeBalances(market);
    const { inventoryUsdc } = this.size(g.sport);
    const low = Math.min(8_000_000, inventoryUsdc * 400_000);
    if (Math.min(bal.yes, bal.no) >= low) return;
    const total = Math.min(inventoryUsdc, Math.floor(bal.usdc / 1e6) - 5) * 1_000_000;
    if (total < 5_000_000) return;
    for (const dir of ["usdcToYes", "usdcToNo"] as const) {
      const m = await chain.pm.fetchMarket(market);
      if (!m || m.resolved) return;
      const p = marketState(m).price;
      const amt = Math.round(total * (dir === "usdcToYes" ? p : 1 - p));
      if (amt < 1_000_000) continue;
      const sig = await chain.pm.send.swap(market, dir, amt, minOutput(quoteSwap(m, dir, amt), 300));
      this.event("inventory_topped_up", g, { dir, amt, sig });
    }
  }

  /**
   * After settlement, pull the keeper's liquidity and winning inventory back so the next slate can
   * be funded. If a step fails, `src/sweep.ts` can be run later: both claims stay open.
   */
  private async recycle(g: GameRecord, market: PublicKey) {
    const r = await this.chain.recoverSettled(market);
    if (r.residualsSig) this.event("liquidity_recovered", g, { sig: r.residualsSig });
    if (r.claimSig) this.event("winnings_claimed", g, { sig: r.claimSig });
    for (const e of r.errors) this.opt.log(`recover ${g.key}: ${e}`);
  }

  snapshot(): GameRecord[] {
    return Object.values(this.games);
  }
}
