import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey, SystemProgram, type ParsedInstruction } from "@solana/web3.js";
import { POOL, isSoccer, poolGameId, poolProblem, type Sport } from "@vantline/model";
import type { Chain } from "./chain";
import type { ConsensusBook } from "./consensus";

/** What the keeper remembers about a user-funded pool. The stakes themselves live on chain. */
interface PoolRecord {
  vault: string;
  gameId: string;
  key?: string;
  sport?: Sport;
  startTs?: number;
  /** Creator's launch deposit, read from the transaction that made the pool. */
  deposit?: { from: string; lamports: number; sig: string };
  state: "open" | "launched" | "resolved" | "done" | "ignored";
  winner?: "yes" | "no";
  finalSeenTs?: number;
  /** Set before the deposit is sent back, so a crash can't pay it twice. */
  depositReturned?: boolean;
}

export interface PoolOptions {
  dataDir: string;
  /** Lamports the creator must have paid the keeper to cover launch rent. 0 = the keeper pays. */
  depositLamports: number;
  /** Wait after the final score before settling, in case it gets corrected. */
  challengeSecs: number;
  log: (msg: string, extra?: Record<string, unknown>) => void;
}

const brief = (e: any) =>
  /Error Message: [^"\n]*/.exec([e?.message, ...(e?.logs ?? [])].join(" "))?.[0] ?? String(e?.message ?? e).split(/\r?\n/)[0].slice(0, 200);

/**
 * Launches and settles pools that users open and pay for themselves (see packages/model/src/pools).
 * The keeper never stakes and never holds stakes: it launches a pool once stakes close, then reports
 * the winner when both score sources agree on the final.
 */
export class PoolKeeper {
  private pools: Record<string, PoolRecord> = {};
  private file: string;
  private running = false;
  private lastScan = 0;

  constructor(private chain: Chain, private book: ConsensusBook, private opt: PoolOptions) {
    this.file = join(opt.dataDir, `pools-${chain.cfg.cluster}.json`);
    if (existsSync(this.file)) this.pools = JSON.parse(readFileSync(this.file, "utf8"));
  }

  private save() {
    writeFileSync(this.file, JSON.stringify(this.pools, null, 2));
  }

  async tick(now = Math.floor(Date.now() / 1000)): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const due = Object.values(this.pools).some((p) => p.state === "open" && p.startTs && Math.abs(p.startTs - POOL.closeBeforeStartSecs - now) < 90);
      if (now - this.lastScan < (due ? 5 : 20)) return;
      this.lastScan = now;
      // Every vault that names this keeper as its resolver (after the 8-byte tag and the creator's key).
      const all = await (this.chain.pm.program.account as any).betVault.all([{ memcmp: { offset: 40, bytes: this.chain.keeper.publicKey.toBase58() } }]);
      // Biggest pot first: where the keeper pays for launches, each game gets one.
      const pot = (a: any) => Number(a.yesTotal) + Number(a.noTotal);
      all.sort((a: any, b: any) => pot(b.account) - pot(a.account));
      for (const { publicKey, account } of all) {
        await this.step(publicKey, account, now).catch((e) => this.opt.log(`pool ${publicKey.toBase58().slice(0, 8)}: ${brief(e)}`));
      }
    } finally {
      this.running = false;
    }
  }

  /** Days to fetch again because a pool's game has left the current scoreboards. */
  missingDates(now = Math.floor(Date.now() / 1000)): { sport: Sport; ymd: string }[] {
    const out = new Map<string, { sport: Sport; ymd: string }>();
    for (const p of Object.values(this.pools)) {
      if (p.state !== "launched" || !p.key || !p.startTs || now < p.startTs || this.book.get(p.key)) continue;
      const [sport, ymd] = p.key.split(":");
      out.set(`${sport}:${ymd}`, { sport: sport as Sport, ymd });
    }
    return [...out.values()];
  }

  private async step(vault: PublicKey, v: any, now: number) {
    const id = vault.toBase58();
    let p = this.pools[id];
    if (p?.state === "done" || p?.state === "ignored") return;
    if (!p) {
      const gameId = poolGameId(Buffer.from(v.name).toString("utf8").replace(/\0+$/, ""));
      p = { vault: id, gameId: gameId ?? "", state: "open" };
      if (!gameId || v.settled || v.voided) p.state = "ignored";
      this.pools[id] = p;
      this.save();
      if (p.state === "ignored") return;
      this.opt.log(`pool ${id.slice(0, 8)} for game ${gameId}`);
    }
    if (v.launched && p.state === "open") {
      p.state = "launched";
      this.save();
    }
    if (v.settled && p.state !== "done") {
      p.state = "done";
      this.save();
      return;
    }
    if (!p.key) this.matchGame(p);

    if (p.state === "open") return this.launch(vault, v, p, now);
    if (p.state === "launched") return this.resolve(vault, v, p, now);
    if (p.state === "resolved") return this.settle(vault, p);
  }

  private matchGame(p: PoolRecord) {
    for (const key of this.book.keys()) {
      const m = this.book.meta(key);
      if (m?.providerId !== p.gameId || !m.startTs) continue;
      Object.assign(p, { key, sport: m.sport, startTs: m.startTs });
      this.save();
      return;
    }
  }

  private async launch(vault: PublicKey, v: any, p: PoolRecord, now: number) {
    const commitEnd = Number(v.commitEndTs);
    if (now < commitEnd) return;
    const giveUp = async (why: string) => {
      this.opt.log(`pool ${p.vault.slice(0, 8)} not launched, stakes are refundable: ${why}`);
      await this.returnDeposit(p);
      p.state = "ignored";
      this.save();
    };
    await this.readDeposit(vault, v, p);
    if (v.refunding) return giveUp("a refund was already taken");
    if (Number(v.yesTotal) === 0 || Number(v.noTotal) === 0) return giveUp("only one side has stakes");
    const share = Number(v.yesTotal) / (Number(v.yesTotal) + Number(v.noTotal));
    if (share < POOL.minSideShare || share > 1 - POOL.minSideShare) return giveUp("too little on one side");
    if (now > commitEnd + POOL.closeBeforeStartSecs + POOL.launchUntilAfterStartSecs) return giveUp("too late to launch");
    if (!p.key || !p.startTs || !p.sport) return; // the scoreboard may still turn up
    const bad = poolProblem(
      {
        resolver: v.resolver.toBase58(), collateralMint: v.collateralMint.toBase58(), commitEndTs: commitEnd, marketEndTs: Number(v.marketEndTs),
        lpBps: Number(v.lpBps), allowlistLen: Number(v.allowlistLen), voidGraceSecs: Number(v.voidGraceSecs),
      },
      { keeper: this.chain.keeper.publicKey.toBase58(), usdcMint: this.chain.cfg.usdcMint, startTs: p.startTs, sport: p.sport },
    );
    if (bad) return giveUp(bad);
    const c = this.book.get(p.key);
    if (!c) return;
    if (c.fast.status === "cancelled" || c.fast.status === "final") return giveUp(`the game is ${c.fast.status}`);
    // A game only one site lists could never be settled.
    if (isSoccer(p.sport) && c.agreeing.length < 2) return;
    if ((p.deposit?.lamports ?? 0) < this.opt.depositLamports) return giveUp("the launch deposit wasn't paid");
    if (this.opt.depositLamports === 0 && Object.values(this.pools).some((x) => x.gameId === p.gameId && x.state !== "open" && x.state !== "ignored")) return giveUp("a bigger pool for this game was launched");
    const r = await this.chain.pm.send.launchBetVault(vault);
    p.state = "launched";
    this.save();
    this.opt.log(`pool launched ${p.key}`, { vault: p.vault, sig: (r as any).signature, yes: Number(v.yesTotal) / 1e6, no: Number(v.noTotal) / 1e6 });
  }

  private async resolve(vault: PublicKey, v: any, p: PoolRecord, now: number) {
    const c = p.key ? this.book.get(p.key) : null;
    if (c?.final) {
      const winner = c.final.homeScore > c.final.awayScore ? "yes" : "no";
      // A corrected score starts the wait again.
      if (p.winner !== winner) {
        Object.assign(p, { winner, finalSeenTs: now });
        this.save();
      }
    } else if (c?.finalConflict) return;
    // Never finished (cancelled or abandoned): once the program allows it, give everyone their stake back.
    if (!p.winner && now > Number(v.marketEndTs) + Number(v.voidGraceSecs) + 600) {
      const sig = await this.chain.pm.send.voidBetVault(vault);
      p.state = "done";
      this.save();
      this.opt.log(`pool called off ${p.key}`, { vault: p.vault, sig });
      return;
    }
    if (!p.winner || !p.finalSeenTs || now < p.finalSeenTs + this.opt.challengeSecs || now < Number(v.marketEndTs)) return;
    const m = await this.chain.pm.fetchMarket(v.market);
    if (m && !m.resolved) {
      if (now < Number(m.endTs)) return;
      const sig = await this.chain.pm.send.resolveBetVault(vault, p.winner);
      this.opt.log(`pool resolved ${p.key}`, { vault: p.vault, winner: p.winner, sig });
    }
    p.state = "resolved";
    this.save();
    await this.settle(vault, p);
  }

  private async settle(vault: PublicKey, p: PoolRecord) {
    const sig = await this.chain.pm.send.settleBetVault(vault);
    p.state = "done";
    this.save();
    this.opt.log(`pool settled ${p.key}`, { vault: p.vault, sig });
  }

  /** Read the creator's payment to the keeper from the transaction that created the pool. */
  private async readDeposit(vault: PublicKey, v: any, p: PoolRecord) {
    if (p.deposit || this.opt.depositLamports === 0) return;
    const c = this.chain.connection;
    let before: string | undefined;
    let first: string | undefined;
    for (let page = 0; page < 5; page++) {
      const sigs = await c.getSignaturesForAddress(vault, { before, limit: 1000 });
      if (sigs.length) first = sigs[sigs.length - 1].signature;
      if (sigs.length < 1000) break;
      before = first;
    }
    if (!first) throw new Error("the pool's first transaction isn't available yet");
    const tx = await c.getParsedTransaction(first, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    if (!tx) throw new Error("the pool's first transaction isn't available yet");
    const creator = v.authority.toBase58();
    const keeper = this.chain.keeper.publicKey.toBase58();
    const lamports = tx.meta?.err
      ? 0
      : tx.transaction.message.instructions
          .map((i) => i as ParsedInstruction)
          .filter((i) => i.program === "system" && i.parsed?.type === "transfer" && i.parsed.info.source === creator && i.parsed.info.destination === keeper)
          .reduce((n, i) => n + Number(i.parsed.info.lamports), 0);
    // One payment covers one pool, even if a single transaction touched several.
    const used = Object.values(this.pools).some((x) => x.deposit?.sig === first && x.deposit.lamports > 0);
    p.deposit = { from: creator, lamports: used ? 0 : lamports, sig: first };
    this.save();
  }

  /** A pool that never launched didn't use its deposit, so it goes back to whoever paid it. */
  private async returnDeposit(p: PoolRecord) {
    const amount = (p.deposit?.lamports ?? 0) - POOL.depositKeptLamports;
    if (p.depositReturned || amount <= 0) return;
    p.depositReturned = true;
    this.save();
    const sig = await this.chain.send(
      [SystemProgram.transfer({ fromPubkey: this.chain.keeper.publicKey, toPubkey: new PublicKey(p.deposit!.from), lamports: amount })],
      [],
      20_000,
    );
    this.opt.log(`pool deposit returned`, { vault: p.vault, sol: amount / 1e9, sig });
  }
}
