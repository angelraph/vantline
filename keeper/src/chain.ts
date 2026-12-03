import { readFileSync, existsSync } from "node:fs";
import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { join } from "node:path";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  type Signer,
} from "@solana/web3.js";
import { AnchorProvider, BN, Program, Wallet } from "@anchor-lang/core";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import type { ClusterConfig } from "@vantline/config";
import { LEAGUES, signMemo, type Sport } from "@vantline/model";

const ROOT = join(__dirname, "..", "..");

export function loadKeypair(path: string): Keypair {
  const p = path.replace(/^~/, process.env.HOME ?? process.env.USERPROFILE ?? "");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
}

export function loadScoreFeedIdl(): any {
  const candidates = [join(ROOT, "target", "idl", "scorefeed.json"), join(ROOT, "packages", "config", "idl", "scorefeed.json")];
  const f = candidates.find((c) => existsSync(c));
  if (!f) throw new Error("scorefeed IDL not found; run scripts/build-program.sh");
  return JSON.parse(readFileSync(f, "utf8"));
}

export const STATUS = { scheduled: 0, live: 1, final: 2, cancelled: 3 } as const;

export function teamBytes(t: string): number[] {
  const b = Buffer.alloc(4);
  b.write(t.slice(0, 4), "ascii");
  return [...b];
}

export class Chain {
  readonly connection: Connection;
  readonly provider: AnchorProvider;
  readonly pm: PmAmmClient;
  readonly feedProgram: Program | null;
  readonly feedPda: PublicKey | null;

  constructor(readonly cfg: ClusterConfig, readonly keeper: Keypair, opts: { scoreFeedOnThisCluster: boolean }) {
    this.connection = new Connection(cfg.rpc, {
      commitment: "confirmed",
      // Without a timeout one dead socket (after the machine sleeps, say) blocks a game for minutes.
      fetch: (url, init) => fetch(url as any, { ...(init as any), signal: AbortSignal.timeout(15_000) }) as any,
    });
    this.provider = new AnchorProvider(this.connection, new Wallet(keeper), { commitment: "confirmed" });
    this.pm = PmAmmClient.fromProvider(this.provider, new PublicKey(cfg.pmAmmProgram), new PublicKey(cfg.usdcMint));
    if (opts.scoreFeedOnThisCluster) {
      const idl = loadScoreFeedIdl();
      idl.address = cfg.scoreFeedProgram;
      this.feedProgram = new Program(idl, this.provider);
      this.feedPda = PublicKey.findProgramAddressSync([Buffer.from("feed"), keeper.publicKey.toBuffer()], this.feedProgram.programId)[0];
    } else {
      this.feedProgram = null;
      this.feedPda = null;
    }
  }

  gamePda(gameId: bigint): PublicKey {
    if (!this.feedProgram || !this.feedPda) throw new Error("no scorefeed on this cluster");
    const id = Buffer.alloc(8);
    id.writeBigUInt64LE(gameId);
    return PublicKey.findProgramAddressSync([Buffer.from("game"), this.feedPda.toBuffer(), id], this.feedProgram.programId)[0];
  }

  async send(ixs: TransactionInstruction[], signers: Signer[] = [], cu = 1_000_000): Promise<string> {
    const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: cu }));
    // Small priority fee on mainnet so score transactions land under load (default 2,000
    // micro-lamports/CU: about 0.000002 SOL on a 1M CU budget).
    const price = Number(process.env.PRIORITY_MICROLAMPORTS ?? (this.cfg.cluster === "mainnet" ? 2000 : 0));
    if (price > 0) tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: price }));
    tx.add(...ixs);
    return this.provider.sendAndConfirm(tx, signers, { commitment: "confirmed" });
  }

  // ---------------- ScoreFeed ----------------

  async ensureFeed(quorum = 1, finalQuorum = 2): Promise<PublicKey> {
    const p = this.feedProgram!;
    const info = await this.connection.getAccountInfo(this.feedPda!);
    if (!info) {
      await p.methods
        .initFeed(quorum, finalQuorum)
        .accounts({ feed: this.feedPda, authority: this.keeper.publicKey, systemProgram: SystemProgram.programId } as any)
        .rpc();
    }
    return this.feedPda!;
  }

  async fetchGame(gameId: bigint): Promise<any | null> {
    return (this.feedProgram!.account as any).game.fetchNullable(this.gamePda(gameId));
  }

  async initGame(a: { gameId: bigint; sport: Sport; home: string; away: string; startTs: number; homeSpread: number }): Promise<PublicKey> {
    const game = this.gamePda(a.gameId);
    if (await this.connection.getAccountInfo(game)) return game;
    await this.feedProgram!.methods
      .initGame({
        gameId: new BN(a.gameId.toString()),
        sport: LEAGUES[a.sport].code,
        home: teamBytes(a.home),
        away: teamBytes(a.away),
        startTs: new BN(a.startTs),
        homeSpreadX10: Math.round(a.homeSpread * 10),
      })
      .accounts({ feed: this.feedPda, game, authority: this.keeper.publicKey, systemProgram: SystemProgram.programId } as any)
      .rpc();
    return game;
  }

  async ixSetMarket(gameId: bigint, market: PublicKey): Promise<TransactionInstruction> {
    return this.feedProgram!.methods
      .setMarket(market)
      .accounts({ feed: this.feedPda, game: this.gamePda(gameId), authority: this.keeper.publicKey } as any)
      .instruction();
  }

  async ixPostUpdate(gameId: bigint, u: { seq: number; status: number; period: number; clockMs: number; homeScore: number; awayScore: number; fairBps: number; sources: number }): Promise<TransactionInstruction> {
    return this.feedProgram!.methods
      .postUpdate(u)
      .accounts({ feed: this.feedPda, game: this.gamePda(gameId), authority: this.keeper.publicKey } as any)
      .instruction();
  }

  async ixFinalize(gameId: bigint, f: { seq: number; homeScore: number; awayScore: number; sources: number }): Promise<TransactionInstruction> {
    return this.feedProgram!.methods
      .finalize(f)
      .accounts({ feed: this.feedPda, game: this.gamePda(gameId), authority: this.keeper.publicKey } as any)
      .instruction();
  }

  // ---------------- Memo score records (mainnet fallback, no program deploy) ----------------

  static MEMO = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

  private signKey?: KeyObject;
  /** Base64 ed25519 signature by the keeper wallet. */
  private signText(text: string): string {
    // Node takes raw ed25519 seeds in a PKCS#8 wrapper, which is this fixed prefix plus the 32 bytes.
    this.signKey ??= createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), this.keeper.secretKey.subarray(0, 32)]), format: "der", type: "pkcs8" });
    return sign(null, Buffer.from(text, "utf8"), this.signKey).toString("base64");
  }

  ixMemo(record: Record<string, unknown>): TransactionInstruction {
    return new TransactionInstruction({
      programId: Chain.MEMO,
      keys: [{ pubkey: this.keeper.publicKey, isSigner: true, isWritable: false }],
      data: Buffer.from(signMemo(record, (body) => this.signText(body)), "utf8"),
    });
  }

  // ---------------- pm-AMM ----------------

  async ixEnsureOutcomeAtas(market: PublicKey): Promise<TransactionInstruction[]> {
    const owner = this.keeper.publicKey;
    return [this.pm.yesMint(market), this.pm.noMint(market)].map((mint) =>
      createAssociatedTokenAccountIdempotentInstruction(owner, getAssociatedTokenAddressSync(mint, owner), owner, mint),
    );
  }

  async outcomeBalances(market: PublicKey): Promise<{ yes: number; no: number; usdc: number }> {
    const owner = this.keeper.publicKey;
    const accts = [this.pm.yesMint(market), this.pm.noMint(market), new PublicKey(this.cfg.usdcMint)].map((m) =>
      getAssociatedTokenAddressSync(m, owner),
    );
    const infos = await this.connection.getMultipleParsedAccounts(accts);
    const amt = (i: number) => Number((infos.value[i]?.data as any)?.parsed?.info?.tokenAmount?.amount ?? 0);
    return { yes: amt(0), no: amt(1), usdc: amt(2) };
  }

  async usdcBalance(): Promise<number> {
    const ata = getAssociatedTokenAddressSync(new PublicKey(this.cfg.usdcMint), this.keeper.publicKey);
    const info = await this.connection.getParsedAccountInfo(ata);
    return Number((info.value?.data as any)?.parsed?.info?.tokenAmount?.amount ?? 0);
  }

  /** An unresolved market this keeper already created under `name`, if any. */
  async findOwnMarket(name: string): Promise<{ market: string; endTs: number } | null> {
    const all = await (this.pm.program.account as any).market.all([{ memcmp: { offset: 8, bytes: this.keeper.publicKey.toBase58() } }]);
    const hit = all.find((x: any) => !x.account.resolved && Buffer.from(x.account.name).toString("utf8").replace(/\0+$/, "") === name);
    return hit ? { market: hit.publicKey.toBase58(), endTs: Number(hit.account.endTs) } : null;
  }

  /**
   * Collect everything the keeper is owed from a resolved market. withdrawLiquidity is rejected
   * once a market is resolved, so the LP side comes out as residual YES/NO tokens, which
   * claimWinnings then burns for USDC along with the shield inventory. Safe to repeat.
   */
  async recoverSettled(market: PublicKey): Promise<{ residualsSig?: string; claimSig?: string; errors: string[] }> {
    const out: { residualsSig?: string; claimSig?: string; errors: string[] } = { errors: [] };
    const text = (e: any) => [e?.message, ...(e?.logs ?? [])].join(" ");
    const brief = (e: any) => /Error Message: [^"]*/.exec(text(e))?.[0] ?? String(e?.message ?? e).slice(0, 200);
    try {
      const lp = await this.pm.fetchLpPosition(market, this.keeper.publicKey);
      if (lp) out.residualsSig = await this.pm.send.claimLpResiduals(market);
    } catch (e: any) {
      if (!/NoResidualsToClaim/i.test(text(e))) out.errors.push(`residuals: ${brief(e)}`);
    }
    try {
      const bal = await this.outcomeBalances(market);
      if (bal.yes + bal.no > 0) out.claimSig = await this.pm.send.claimWinnings(market);
    } catch (e: any) {
      out.errors.push(`claim: ${brief(e)}`);
    }
    return out;
  }
}
