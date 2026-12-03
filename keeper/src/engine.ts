import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { homeWinProb, planRebalanceFromPrice, pregameHomeProb, secondsRemaining, toSeedBps, type Sport } from "@vantline/model";
import type { Chain } from "./chain";
import { STATUS } from "./chain";
import type { ConsensusBook, Consensus } from "./consensus";
import { marketState, minOutput, quoteSwap } from "./pm-amm-helpers";

/** Persistent per-game keeper state (also read by the web app's API). */
export interface GameRecord {
  key: string;
  gameId: string;
  sport: "nba" | "nfl";
  home: string;
  away: string;
  startTs: number;
  homeSpread: number;
  gamePda?: string;
  market?: string;
  marketEndTs?: number;
  seq: number;
  lastHome: number;
  lastAway: number;
  lastPeriod: number;
  lastFairBps: number;
  status: "scheduled" | "live" | "final" | "resolved" | "cancelled";
  finalTs?: number;
  winner?: "home" | "away";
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
  /** Create markets this many seconds before tip-off. */
  leadSecs: number;
  /** Per-sport override of leadSecs (e.g. open NFL markets a day ahead). */
  leadSecsBySport?: Partial<Record<Sport, number>>;
  /** Market lifetime after tip-off (pm-AMM resolves only after endTs). */
  marketSecsAfterStart: number;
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

export class Engine {
  private games: Record<string, GameRecord> = {};
  private stateFile: string;
  private eventsFile: string;
  private busy = new Set<string>();

  constructor(private chain: Chain, private book: ConsensusBook, private opt: EngineOptions) {
    mkdirSync(opt.dataDir, { recursive: true });
    this.stateFile = join(opt.dataDir, `games-${chain.cfg.cluster}.json`);
    this.eventsFile = join(opt.dataDir, `events-${chain.cfg.cluster}.jsonl`);
    if (existsSync(this.stateFile)) this.games = JSON.parse(readFileSync(this.stateFile, "utf8"));
  }

  private said = new Set<string>();
  /** Log a message once per key (skip notices would otherwise repeat every tick). */
  private once(key: string, msg: string) {
    if (this.said.has(key)) return;
    this.said.add(key);
    this.opt.log(msg);
  }

  private save() {
    writeFileSync(this.stateFile, JSON.stringify(this.games, null, 2));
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
    for (const key of this.book.keys()) {
      if (this.busy.has(key)) continue;
      if ((this.backoff.get(key) ?? 0) > Date.now()) continue;
      this.busy.add(key);
      try {
        await this.step(key, now);
        this.failures.delete(key);
      } catch (e: any) {
        // A transaction can land after the process that sent it stopped, leaving the saved seq
        // behind the chain. Resync from the game account and retry on the next tick.
        const g = this.games[key];
        if (g && this.chain.feedProgram && JSON.stringify(e?.logs ?? e?.message ?? "").includes("BadSequence")) {
          const acct = await this.chain.fetchGame(BigInt(g.gameId)).catch(() => null);
          if (acct) {
            g.seq = Number(acct.seq);
            this.save();
            this.opt.log(`resynced ${key} seq to ${g.seq}`);
            continue;
          }
        }
        // Back off failing games (30s, 60s, ... up to 5 min) so retries don't flood the RPC.
        const n = (this.failures.get(key) ?? 0) + 1;
        this.failures.set(key, n);
        this.backoff.set(key, Date.now() + Math.min(300_000, 30_000 * n));
        this.opt.log(`error ${key} (retry in ${Math.min(300, 30 * n)}s): ${String(e?.message ?? e).split(/\r?\n/)[0]}`, { logs: e?.logs?.slice?.(-4) });
      } finally {
        this.busy.delete(key);
      }
    }
  }

  private async step(key: string, now: number) {
    const c = this.book.get(key);
    const meta = this.book.meta(key);
    if (!c || !meta?.providerId || !meta.startTs) return;

    let g = this.games[key];
    if (!g) {
      if (meta.status !== "scheduled" && meta.status !== "live") return; // only track games we saw before they ended
      g = this.games[key] = {
        key, gameId: meta.providerId, sport: meta.sport, home: meta.home, away: meta.away,
        startTs: meta.startTs, homeSpread: meta.homeSpread ?? 0, seq: 0, lastHome: 0, lastAway: 0,
        lastPeriod: 0, lastFairBps: toSeedBps(pregameHomeProb(meta.sport, meta.homeSpread ?? 0)),
        status: "scheduled", lvrCaptured: 0, rebalances: 0,
      };
      this.save();
    }
    if (g.status === "resolved" || g.status === "cancelled") return;
    if (meta.homeSpread !== undefined && g.status === "scheduled" && !g.market) g.homeSpread = meta.homeSpread;

    // 1. Market + on-chain game, shortly before tip-off (or immediately if already live).
    const lead = this.opt.leadSecsBySport?.[g.sport] ?? this.opt.leadSecs;
    if (!g.market && now >= g.startTs - lead && c.fast.status !== "final") {
      await this.openMarket(g, now);
    }
    if (!g.market) return;

    // 2. Final score: needs final quorum (both sources).
    if (c.final && g.status !== "final") {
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
    if (g.status !== "final" && c.fast.status === "live") {
      const f = c.fast;
      const changed = f.homeScore !== g.lastHome || f.awayScore !== g.lastAway || f.period !== g.lastPeriod;
      if (changed) await this.onScore(g, c, now);
    }

    // 4. Resolve after the challenge window and market expiry.
    if (g.status === "final" && g.finalTs && g.marketEndTs && now >= g.finalTs + this.opt.challengeSecs && now >= g.marketEndTs) {
      await this.resolve(g);
    }
  }

  private async openMarket(g: GameRecord, now: number) {
    const chain = this.chain;
    const seedBps = toSeedBps(pregameHomeProb(g.sport, g.homeSpread));
    const endTs = Math.max(g.startTs + this.opt.marketSecsAfterStart, now + 600);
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
    if (chain.feedProgram) {
      g.gamePda = (await chain.initGame({ gameId: BigInt(g.gameId), sport: g.sport, home: g.home, away: g.away, startTs: g.startTs, homeSpread: g.homeSpread })).toBase58();
    }
    const res = await chain.pm.send.createMarket({ name, durationSecs: endTs - now, initialPriceBps: seedBps, depositUsdc: this.opt.liquidityUsdc });
    g.market = res.marketPda;
    g.marketEndTs = endTs;
    g.lastFairBps = seedBps;
    this.save();
    this.event("market_opened", g, { name, seedBps, endTs, sig: res.signature, liquidityUsdc: this.opt.liquidityUsdc });

    const market = new PublicKey(g.market);
    if (chain.feedProgram) {
      const sig = await chain.send([await chain.ixSetMarket(BigInt(g.gameId), market)]);
      this.event("market_linked", g, { sig });
    }
    // Seed the shield's YES/NO inventory (keeper is market creator: half the 2% fee comes back).
    if (this.opt.inventoryUsdc > 0) {
      const p = seedBps / 10_000;
      const total = this.opt.inventoryUsdc * 2 * 1_000_000;
      for (const [dir, amt] of [["usdcToYes", Math.round(total * p)], ["usdcToNo", Math.round(total * (1 - p))]] as const) {
        const m = await chain.pm.fetchMarket(market);
        const q = quoteSwap(m!, dir, amt);
        const sig = await chain.pm.send.swap(market, dir, amt, minOutput(q, 300));
        this.event("inventory_seeded", g, { dir, amt, sig });
      }
    }
  }

  private async onScore(g: GameRecord, c: Consensus, now: number) {
    const chain = this.chain;
    const f = c.fast;
    const secsLeft = secondsRemaining(g.sport, f.period, f.clockSecs);
    const fair = homeWinProb({ sport: g.sport, homeScore: f.homeScore, awayScore: f.awayScore, secsLeft, homeSpread: g.homeSpread });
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
    const m = await chain.pm.fetchMarket(market);
    if (m && !m.resolved) {
      const s = marketState(m, now);
      if (!s.expired) {
        const bal = await chain.outcomeBalances(market);
        const p = planRebalanceFromPrice(s.price, s.lEff, fair, { minMove: 0.004 });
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
    if (plan) await this.topUpInventory(g, market).catch((e) => this.opt.log(`top-up ${g.key}: ${String(e?.message ?? e).split(/\r?\n/)[0]}`));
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
    g.winner = fin.homeScore > fin.awayScore ? "home" : "away";
    g.lastFairBps = g.winner === "home" ? 10_000 : 0;
    this.save();
    this.event("final", g, { sig, home: fin.homeScore, away: fin.awayScore, sources: fin.sources, settlesAt: g.finalTs + this.opt.challengeSecs });
  }

  private async resolve(g: GameRecord) {
    if (this.opt.dryRun) return;
    const market = new PublicKey(g.market!);
    const m = await this.chain.pm.fetchMarket(market);
    if (m?.resolved) {
      g.status = "resolved";
      this.save();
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
    const low = 8_000_000;
    if (Math.min(bal.yes, bal.no) >= low) return;
    const total = Math.min(this.opt.inventoryUsdc, Math.floor(bal.usdc / 1e6) - 5) * 1_000_000;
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

  /** After settlement, pull the keeper's liquidity and winning inventory back so the next slate can be funded. */
  private async recycle(g: GameRecord, market: PublicKey) {
    const pm = this.chain.pm;
    const me = this.chain.keeper.publicKey;
    try {
      const lp = await pm.fetchLpPosition(market, me);
      if (lp && Number(lp.shares.toString()) > 0) {
        const sig = await pm.send.withdrawLiquidity(market, lp.shares as any);
        this.event("liquidity_withdrawn", g, { sig, shares: lp.shares.toString() });
      }
    } catch (e: any) {
      this.opt.log(`withdraw ${g.key}: ${e.message?.slice(0, 160)}`);
    }
    try {
      const sig = await pm.send.claimWinnings(market);
      this.event("winnings_claimed", g, { sig });
    } catch (e: any) {
      this.opt.log(`claim ${g.key}: ${e.message?.slice(0, 160)}`);
    }
  }

  snapshot(): GameRecord[] {
    return Object.values(this.games);
  }
}
