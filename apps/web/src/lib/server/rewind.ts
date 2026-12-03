import "server-only";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import { getClusterConfig } from "@vantline/config";
import { parseMemo, rewindResults, type RewindTrade } from "@vantline/model";
import { marketState } from "../pm-amm-helpers";
import { cached, conn, signedBy, type MarketView } from "./data";

export interface RewindUpdate {
  sig: string;
  ts: number;
  n: number;
  /** Seconds left in the game. */
  c: number;
  h: number;
  a: number;
  fairBps: number;
  shield?: { pb: number; pa: number; cap: number };
}

export interface RewindRound {
  id: number;
  /** SHA-256 of the hidden script, published before trading. */
  commit: string;
  openSig: string;
  openTs: number;
  playStart: number;
  endTs: number;
  start: { h: number; a: number; fairBps: number };
  updates: RewindUpdate[];
  market: MarketView;
  final?: { sig: string; h: number; a: number; gameId: string; date: string; home: string; away: string; salt: string; events: string; capUsdc: number };
}

export interface RewindView {
  now: number;
  round: RewindRound | null;
  board: { players: number; top: { wallet: string; pnlUsdc: number; rounds: number }[] };
}

const cfg = getClusterConfig("devnet");
const reader = () => PmAmmClient.readOnly(conn("devnet"), new PublicKey(cfg.pmAmmProgram), new PublicKey(cfg.usdcMint));

type Rec = { sig: string; ts: number; j: Record<string, any> };
const read = new Map<string, Rec | null>();

/** The Rewind wallet's signed records, oldest first. */
async function records(): Promise<Rec[]> {
  const wallet = cfg.rewindWallet!;
  const sigs = await conn("devnet").getSignaturesForAddress(new PublicKey(wallet), { limit: 150 });
  const out: Rec[] = [];
  const seen = new Set<string>();
  for (const s of sigs.reverse()) {
    if (s.err) continue;
    let r = read.get(s.signature);
    if (r === undefined) {
      const m = parseMemo(s.memo);
      r = m && m.record.v === 3 && m.record.rw && signedBy(m, wallet) ? { sig: s.signature, ts: s.blockTime ?? 0, j: m.record } : null;
      read.set(s.signature, r);
    }
    const body = r && JSON.stringify(r.j);
    if (!r || seen.has(body!)) continue;
    seen.add(body!);
    out.push(r);
  }
  for (const k of read.keys()) if (read.size > 2000) read.delete(k);
  return out;
}

async function marketView(address: string): Promise<MarketView> {
  const m = await reader().fetchMarket(new PublicKey(address));
  if (!m) throw new Error("round market not found");
  const s = marketState(m);
  return {
    address, priceBps: Math.round(s.price * 10_000), endTs: Number(m.endTs), resolved: s.resolved,
    winner: s.winner === "yes" ? "home" : s.winner === "no" ? "away" : null, secondsLeft: s.secondsLeft, poolUsdc: (s.x * s.price + s.y * (1 - s.price)) / 1e6,
  };
}

export async function rewindView(): Promise<RewindView> {
  const v = await cached("rewind", 1500, async () => {
    const recs = await records();
    const open = recs.filter((r) => r.j.t === "open").at(-1);
    const board = recs.filter((r) => r.j.t === "board").at(-1)?.j;
    let round: RewindRound | null = null;
    if (open) {
      const mine = recs.filter((r) => r.j.rw === open.j.rw);
      const f = mine.find((r) => r.j.t === "final");
      round = {
        id: open.j.rw, commit: open.j.k, openSig: open.sig, openTs: open.ts, playStart: open.j.p0, endTs: open.j.e,
        start: { h: open.j.h, a: open.j.a, fairBps: open.j.f },
        updates: mine.filter((r) => r.j.t === "score").sort((x, y) => x.j.n - y.j.n).map(({ sig, ts, j }) => ({
          sig, ts, n: j.n, c: j.c, h: j.h, a: j.a, fairBps: j.f, shield: j.shield ? { pb: j.pb, pa: j.pa, cap: j.cap } : undefined,
        })),
        market: await marketView(open.j.m),
        final: f && { sig: f.sig, h: f.j.h, a: f.j.a, gameId: f.j.g, date: f.j.d, home: f.j.hm, away: f.j.aw, salt: f.j.x, events: f.j.ev, capUsdc: f.j.cap / 1e6 },
      };
    }
    return { round, board: { players: board?.pl ?? 0, top: (board?.top ?? []).map(([wallet, c, rounds]: [string, number, number]) => ({ wallet, pnlUsdc: c / 100, rounds })) } };
  });
  return { now: Date.now() / 1000, ...v };
}

export interface RewindResult {
  name: string;
  /** Null while the round is still running, or if the wallet didn't trade in it. */
  pnlUsdc: number | null;
  resolved: boolean;
  trades: number;
}

/** What one wallet made in a round, worked out from its transactions on chain. */
export async function rewindResult(market: string, wallet: string): Promise<RewindResult> {
  const pk = new PublicKey(market);
  const owner = new PublicKey(wallet);
  return cached(`rewind-result:${market}:${wallet}`, 8000, async () => {
    const pm = reader();
    const m = await pm.fetchMarket(pk);
    if (!m || m.authority.toBase58() !== cfg.rewindWallet) throw new Error("not a Rewind round");
    const s = marketState(m);
    const name = Buffer.from(m.name as any).toString("utf8").replace(/\0+$/, "");
    if (!s.resolved) return { name, pnlUsdc: null, resolved: false, trades: 0 };
    const c = conn("devnet");
    const mints = [pm.yesMint(pk), pm.noMint(pk)];
    const lists = await Promise.all(mints.map((x) => c.getSignaturesForAddress(getAssociatedTokenAddressSync(x, owner), { limit: 100 })));
    const endTs = Number(m.endTs);
    const sigs = [...new Map(lists.flat().filter((x) => !x.err && (x.blockTime ?? 0) <= endTs).map((x) => [x.signature, x])).keys()];
    const trades: RewindTrade[] = [];
    for (const sig of sigs) {
      const tx = await c.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
      if (!tx?.meta) throw new Error("trade not available yet");
      const sum = (l: typeof tx.meta.preTokenBalances, mint: string) => (l ?? []).filter((b) => b.owner === wallet && b.mint === mint).reduce((n, b) => n + Number(b.uiTokenAmount.amount), 0);
      const d = (mint: string) => sum(tx.meta!.postTokenBalances, mint) - sum(tx.meta!.preTokenBalances, mint);
      trades.push({ wallet, usdc: d(cfg.usdcMint), yes: d(mints[0].toBase58()), no: d(mints[1].toBase58()) });
    }
    return { name, pnlUsdc: trades.length ? rewindResults(trades, s.winner === "yes")[0].pnl / 1e6 : null, resolved: true, trades: trades.length };
  });
}
