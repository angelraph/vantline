import { createHash, randomBytes, randomInt } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import {
  REWIND, REWIND_MARKET_SECS, packEvents, rewindClock, rewindCommitText, rewindFair, rewindResults, rewindScoreAt, toSeedBps,
  type RewindScript, type RewindTrade,
} from "@vantline/model";
import type { Chain } from "./chain";
import { minOutput, quoteSwap } from "./pm-amm-helpers";
import { shieldMove, type ShieldMove } from "./shield";

interface Round {
  id: number;
  script: RewindScript;
  salt: string;
  market?: string;
  endTs?: number;
  /** When the game clock starts (unix seconds). */
  playStart?: number;
  announced?: boolean;
  /** The market opened but couldn't be announced in time, so it is only settled and its funds collected. */
  missed?: boolean;
  seq: number;
  lastH: number;
  lastA: number;
  lastC: number;
  lastFairBps: number;
  lastPostTs: number;
  resolved?: boolean;
  revealed?: boolean;
  refills?: number;
  captured: number;
}

interface State {
  nextId: number;
  round?: Round;
  /** Requests at or before this time have been dealt with. */
  servedTs: number;
  /** Recently played games, so they don't repeat. */
  recent: string[];
  day: string;
  today: number;
  /** Lifetime result per wallet: [raw USDC profit, rounds]. */
  players: Record<string, [number, number]>;
}

export interface RewindOptions {
  dataDir: string;
  liquidityUsdc: number;
  inventoryUsdc: number;
  maxPerDay: number;
  /** Stop opening rounds below this balance. */
  minSolLamports: number;
  log: (msg: string, extra?: Record<string, unknown>) => void;
}

const brief = (e: any) => /Error Message: [^"\n]*/.exec([e?.message, ...(e?.logs ?? [])].join(" "))?.[0] ?? String(e?.message ?? e).split(/\r?\n/)[0].slice(0, 200);
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Runs Rewind rounds (see packages/model/src/rewind) on devnet, on request, one at a time. It has its
 * own wallet and never writes to ScoreFeed, so replays can't be mistaken for live scores.
 */
export class RewindKeeper {
  private st: State = { nextId: 1, servedTs: 0, recent: [], day: "", today: 0, players: {} };
  private file: string;
  private busy = false;
  private lastPoll = 0;
  private retryAt = 0;
  private said = "";

  constructor(private chain: Chain, private library: RewindScript[], private opt: RewindOptions) {
    if (chain.cfg.realMoney) throw new Error("Rewind is for test money only: the keeper knows how each game ends");
    this.file = join(opt.dataDir, "rewind-devnet.json");
    if (existsSync(this.file)) this.st = JSON.parse(readFileSync(this.file, "utf8"));
    else this.st.servedTs = Math.floor(Date.now() / 1000);
  }

  private save() {
    writeFileSync(this.file, JSON.stringify(this.st, null, 1));
  }

  async tick(now = Date.now() / 1000): Promise<void> {
    if (this.busy || now < this.retryAt) return;
    this.busy = true;
    try {
      const r = this.st.round;
      if (!r) await this.waitForRequest(now);
      else if (!r.announced) await this.open(r);
      else if (now < r.endTs!) await this.play(r, now);
      else await this.finish(r, now);
    } catch (e) {
      this.opt.log(`rewind: ${brief(e)}`);
      this.retryAt = Date.now() / 1000 + 2;
    } finally {
      this.busy = false;
    }
  }

  private async waitForRequest(now: number) {
    if (now - this.lastPoll < 2) return;
    this.lastPoll = now;
    const sigs = await this.chain.connection.getSignaturesForAddress(this.chain.keeper.publicKey, { limit: 15 });
    // Only fresh requests count, so none left over from downtime or from the last round starts a new one.
    const ask = sigs.find((s) => !s.err && s.memo?.includes(REWIND.requestMemo) && (s.blockTime ?? 0) > this.st.servedTs && now - (s.blockTime ?? 0) < 60);
    if (!ask) return;
    const why = await this.refusal(now);
    if (why) {
      if (why !== this.said) this.opt.log(`rewind request refused: ${why}`);
      this.said = why;
      this.st.servedTs = ask.blockTime!;
      this.save();
      return;
    }
    const fresh = this.library.filter((s) => !this.st.recent.includes(s.gameId));
    const script = fresh[randomInt(fresh.length)];
    const { h, a } = script.events[0];
    this.st.recent = [...this.st.recent, script.gameId].slice(-Math.floor(this.library.length / 2));
    this.st.today++;
    this.st.round = {
      id: this.st.nextId++, script, salt: randomBytes(16).toString("hex"), seq: 0, lastH: h, lastA: a, lastC: REWIND.gameSecs,
      lastFairBps: toSeedBps(rewindFair({ h, a }, REWIND.gameSecs, script.homeSpread)), lastPostTs: 0, captured: 0,
    };
    this.save();
    await this.open(this.st.round);
  }

  private async refusal(now: number): Promise<string | null> {
    const day = new Date(now * 1000).toISOString().slice(0, 10);
    if (this.st.day !== day) Object.assign(this.st, { day, today: 0 });
    if (this.st.today >= this.opt.maxPerDay) return "daily limit reached";
    if ((await this.chain.connection.getBalance(this.chain.keeper.publicKey)) < this.opt.minSolLamports) return "low on devnet SOL";
    if ((await this.chain.usdcBalance()) < (this.opt.liquidityUsdc + 2 * this.opt.inventoryUsdc) * 1e6) return "low on test USDC";
    return null;
  }

  private commit(r: Round): string {
    return createHash("sha256").update(rewindCommitText({ ...r.script, events: packEvents(r.script.events), salt: r.salt })).digest("hex");
  }

  private async open(r: Round) {
    const chain = this.chain;
    const name = `Vantline Rewind ${r.id}`;
    if (!r.market) {
      const found = await chain.findOwnMarket(name);
      if (found) Object.assign(r, found);
      else {
        const res = await chain.pm.send.createMarket({ name, durationSecs: REWIND_MARKET_SECS, initialPriceBps: r.lastFairBps, depositUsdc: this.opt.liquidityUsdc });
        r.market = res.marketPda;
        r.endTs = Number((await chain.pm.fetchMarket(new PublicKey(res.marketPda)))!.endTs);
      }
      r.playStart = r.endTs! - REWIND.tailSecs - REWIND.playSecs;
      this.save();
    }
    if (Date.now() / 1000 > r.playStart!) {
      r.announced = r.missed = true;
      this.save();
      return this.opt.log(`rewind ${r.id} missed its start`);
    }
    const market = new PublicKey(r.market!);
    const { h, a } = r.script.events[0];
    await this.stock(r, market).catch((e) => this.opt.log(`rewind ${r.id} stock: ${brief(e)}`));
    const sig = await chain.send([chain.ixMemo({ v: 3, rw: r.id, t: "open", m: r.market, k: this.commit(r), p0: r.playStart, e: r.endTs, h, a, f: r.lastFairBps })], [], 400_000);
    r.announced = true;
    this.save();
    this.opt.log(`rewind ${r.id} open`, { market: r.market, sig });
  }

  /** Both shield swaps in one transaction, so players never see the price between them. */
  private async stock(r: Round, market: PublicKey, topUp = false) {
    const chain = this.chain;
    const [m, bal] = await Promise.all([chain.pm.fetchMarket(market), chain.outcomeBalances(market)]);
    const total = Math.min(this.opt.inventoryUsdc * 2e6, topUp ? bal.usdc * 0.9 : Infinity);
    if (!m || m.resolved || (!topUp && bal.yes + bal.no > 0) || total < 10e6) return;
    const p = r.lastFairBps / 10_000;
    const ixs = await chain.ixEnsureOutcomeAtas(market);
    for (const [direction, share] of [["usdcToYes", p], ["usdcToNo", 1 - p]] as const) {
      const amountIn = Math.round(total * share);
      ixs.push(await chain.pm.ix.swap({ signer: chain.keeper.publicKey, market, direction, amountIn, minOutput: minOutput(quoteSwap(m, direction, amountIn), 1000), creatorAuthority: m.authority }));
    }
    await chain.send(ixs, [], 1_400_000);
  }

  private async play(r: Round, now: number) {
    if (r.missed || now < r.playStart!) return;
    const c = Math.floor(rewindClock(now, r.playStart!));
    const s = rewindScoreAt(r.script.events, c);
    const fairBps = Math.round(rewindFair(s, c, r.script.homeSpread) * 10_000);
    const scored = s.h !== r.lastH || s.a !== r.lastA;
    const over = c === 0 && r.lastC !== 0;
    const drifted = now - r.lastPostTs >= REWIND.driftSecs && Math.abs(fairBps - r.lastFairBps) >= 50;
    if (!scored && !over && !drifted) return;
    const chain = this.chain;
    const shield = await shieldMove(chain, new PublicKey(r.market!), fairBps / 10_000, Math.floor(now));
    const memo = { v: 3, rw: r.id, t: "score", n: r.seq + 1, c, h: s.h, a: s.a, f: fairBps, ...shield.memo };
    const sig = await chain.send([...shield.ixs, chain.ixMemo(memo)], [], shield.plan ? 1_300_000 : 400_000);
    Object.assign(r, { seq: r.seq + 1, lastH: s.h, lastA: s.a, lastC: c, lastFairBps: fairBps, lastPostTs: now });
    if (shield.plan) r.captured += Math.max(0, shield.plan.capturedValue);
    this.save();
    await this.refill(r, shield, fairBps, now);
    this.opt.log(`rewind ${r.id} ${c}s ${s.a}-${s.h} fair ${fairBps}`, { sig, cap: shield.plan ? +(shield.plan.capturedValue / 1e6).toFixed(3) : undefined, lag: +(Date.now() / 1000 - now).toFixed(1) });
  }

  /** The stock ran short and the pool stopped before fair value: buy more and correct it right away. */
  private async refill(r: Round, shield: ShieldMove, fairBps: number, now: number) {
    const target = Math.min(0.995, Math.max(0.005, fairBps / 10_000));
    const short = shield.wanted && (!shield.plan || Math.abs(shield.plan.priceAfter - target) > 0.01);
    if (!short || (r.refills ?? 0) >= 4 || now > r.endTs! - 8) return;
    r.refills = (r.refills ?? 0) + 1;
    await this.stock(r, new PublicKey(r.market!), true).then(
      () => Object.assign(r, { lastPostTs: 0, lastFairBps: -10_000 }),
      (e) => this.opt.log(`rewind ${r.id} refill: ${brief(e)}`),
    );
    this.save();
    this.opt.log(`rewind ${r.id} refilled`);
  }

  private async finish(r: Round, now: number) {
    const chain = this.chain;
    const market = new PublicKey(r.market!);
    const last = r.script.events.at(-1)!;
    const homeWon = last.h > last.a;
    if (!r.resolved) {
      if (!(await chain.pm.fetchMarket(market))?.resolved) {
        try {
          await chain.pm.send.resolveMarket(market, homeWon ? "yes" : "no");
        } catch (e) {
          // The chain's clock can run a few seconds behind ours.
          if (/not expired/i.test(brief(e)) && now < r.endTs! + 60) return void (this.retryAt = now + 1);
          throw e;
        }
      }
      r.resolved = true;
      this.save();
    }
    if (r.missed) {
      this.st.round = undefined;
      this.st.servedTs = Math.floor(Date.now() / 1000);
      this.save();
      return void (await chain.recoverSettled(market));
    }
    if (!r.revealed) {
      const { gameId, date, home, away, events } = r.script;
      await chain.send([chain.ixMemo({ v: 3, rw: r.id, t: "final", h: last.h, a: last.a, g: gameId, d: date, hm: home, aw: away, x: r.salt, cap: Math.round(r.captured), ev: packEvents(events) })], [], 600_000);
      r.revealed = true;
      this.save();
      this.opt.log(`rewind ${r.id} final ${away} ${last.a}-${last.h} ${home}`);
    }
    const trades = await this.trades(market, r.endTs!);
    const results = rewindResults(trades, homeWon);
    for (const x of results) {
      const [pnl, n] = this.st.players[x.wallet] ?? [0, 0];
      this.st.players[x.wallet] = [pnl + x.pnl, n + 1];
    }
    const ours = this.ownWallets();
    const players = Object.entries(this.st.players).filter(([w]) => !ours.has(w));
    const top = [...players].sort((a, b) => b[1][0] - a[1][0]).slice(0, 8).map(([w, [p, n]]) => [w, Math.round(p / 1e4), n]);
    // The round is over even if this last record fails to land; the totals are saved and go out with the next one.
    this.st.round = undefined;
    this.st.servedTs = Math.floor(Date.now() / 1000);
    this.save();
    await chain.send([chain.ixMemo({ v: 3, rw: r.id, t: "board", n: results.filter((x) => !ours.has(x.wallet)).length, pl: players.length, top })], [], 600_000)
      .catch((e) => this.opt.log(`rewind ${r.id} board: ${brief(e)}`));
    const rec = await chain.recoverSettled(market);
    for (const e of rec.errors) this.opt.log(`rewind ${r.id} recover: ${e}`);
  }

  /** Wallets used for our own testing, listed in data/rewind-own-wallets.json. They are never counted as players. */
  private ownWallets(): Set<string> {
    const f = join(this.opt.dataDir, "rewind-own-wallets.json");
    return new Set(existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : []);
  }

  /** Every trade others made in the market before it closed. */
  private async trades(market: PublicKey, endTs: number): Promise<RewindTrade[]> {
    const c = this.chain.connection;
    const me = this.chain.keeper.publicKey.toBase58();
    const [yes, no, usdc] = [this.chain.pm.yesMint(market), this.chain.pm.noMint(market), this.chain.cfg.usdcMint].map(String);
    const sigs = (await c.getSignaturesForAddress(market, { limit: 1000 })).filter((s) => !s.err && (s.blockTime ?? 0) <= endTs && !s.memo?.includes(`"rw":`));
    const out: RewindTrade[] = [];
    for (const s of sigs) {
      let tx = null;
      for (let i = 0; i < 4 && !tx; i++) {
        if (i) await sleep(800 * i);
        tx = await c.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
      }
      const wallet = tx?.transaction.message.accountKeys.find((k) => k.signer)?.pubkey.toBase58();
      if (!tx?.meta || !wallet || wallet === me) continue;
      const sum = (list: typeof tx.meta.preTokenBalances, mint: string) =>
        (list ?? []).filter((b) => b.owner === wallet && b.mint === mint).reduce((n, b) => n + Number(b.uiTokenAmount.amount), 0);
      const d = (mint: string) => sum(tx!.meta!.postTokenBalances, mint) - sum(tx!.meta!.preTokenBalances, mint);
      out.push({ wallet, usdc: d(usdc), yes: d(yes), no: d(no) });
    }
    return out;
  }
}
