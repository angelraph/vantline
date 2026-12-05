import "server-only";
import { createPublicKey, verify } from "node:crypto";
import { Connection, PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder, BorshEventCoder } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { getClusterConfig, type Cluster } from "@vantline/config";
import {
  ALL_SPORTS, LEAGUES, homeWinProb, isSoccer, parseMemo, phi, phiInv, poolGameId, poolProblem, pregameHomeProb, secondsRemaining, soccerHalfLeft, spreadFromMoneyline, sportFromCode, type ParsedMemo, type Sport,
} from "@vantline/model";
import idl from "@vantline/config/idl/scorefeed.json";
import { marketState } from "../pm-amm-helpers";

export interface MarketView {
  address: string;
  priceBps: number;
  endTs: number;
  resolved: boolean;
  winner: "home" | "away" | null;
  secondsLeft: number;
  poolUsdc: number;
}

/** A user-funded pool for a game (see packages/model/src/pools). */
export interface PoolView {
  address: string;
  homeUsdc: number;
  awayUsdc: number;
  commitEndTs: number;
  launched: boolean;
  refunding: boolean;
  settled: boolean;
  voided: boolean;
  winner: "home" | "away" | null;
}

export interface GameView {
  gameId: string;
  sport: Sport;
  home: string;
  away: string;
  homeName: string;
  awayName: string;
  homeLogo?: string;
  awayLogo?: string;
  startTs: number;
  status: "scheduled" | "live" | "final" | "cancelled";
  period: number;
  clock: string;
  /** Seconds left in the current period (also for soccer, whose own clock counts up). */
  clockSecs: number;
  homeScore: number;
  awayScore: number;
  homeSpread: number;
  /** Model fair home-win probability right now (bps). */
  fairBps: number;
  gamePda?: string;
  homeColor: string;
  awayColor: string;
  homeRecord?: string;
  awayRecord?: string;
  homeLines: number[];
  awayLines: number[];
  lastPlay?: string;
  broadcast?: string;
  venue?: string;
  detail?: string;
  onchain?: { seq: number; homeScore: number; awayScore: number; fairBps: number; sources: number; updatedTs: number; status: number; finalTs: number };
  market?: MarketView;
  pools?: PoolView[];
}

/** Whether a memo record carries a valid signature by `wallet` (see packages/model/src/memo). */
export function signedBy(m: ParsedMemo, wallet: string): boolean {
  if (!m.sig) return false;
  // Node takes raw ed25519 public keys in an SPKI wrapper, which is this fixed prefix plus the 32 bytes.
  const key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), new PublicKey(wallet).toBuffer()]), format: "der", type: "spki" });
  return verify(null, Buffer.from(m.body, "utf8"), key, Buffer.from(m.sig, "base64"));
}

const coder = new BorshAccountsCoder(idl as any);
const events = new BorshEventCoder(idl as any);

const num = (v: any): number => (v != null && typeof v === "object" ? Number(v.toString()) : Number(v ?? 0));

/** Anchor 1.x decodes with the IDL's snake_case names; the app uses camelCase. */
function camel<T = any>(o: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) out[k.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase())] = v;
  return out as T;
}

// ---------- tiny TTL cache (shared by all requests in this server instance) ----------
const cache = new Map<string, { at: number; v: unknown }>();
const inflight = new Map<string, Promise<unknown>>();
const crestCache = new Map<string, string>();
/** The dark-background version of an ESPN crest when it exists, else the normal one. */
async function darkCrest(u: string): Promise<string> {
  const hit = crestCache.get(u);
  if (hit) return hit;
  const dark = u.replace("/500/", "/500-dark/");
  if (dark === u) return u;
  try {
    const r = await fetch(dark, { method: "HEAD", signal: AbortSignal.timeout(3000), next: { revalidate: 86_400 } });
    const best = r.ok ? dark : u;
    crestCache.set(u, best);
    return best;
  } catch {
    return u;
  }
}

export async function cached<T>(key: string, ttlMs: number, f: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = (async () => {
    try {
      const v = await f();
      cache.set(key, { at: Date.now(), v });
      return v;
    } catch (e) {
      // Public RPCs rate-limit; keep serving the last good value instead of failing.
      if (hit) return hit.v as T;
      throw e;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

// ---------- ESPN (display data: names, logos, live clock) ----------
const espnUrl = (sport: Sport) => `https://site.api.espn.com/apis/site/v2/sports/${LEAGUES[sport].espn}/scoreboard`;

/** Goal line and total from the three-way odds, the same way the keeper seeds its markets. */
function soccerLine(o: any): { homeSpread: number; total?: number } {
  if (!o) return { homeSpread: 0 };
  const total = Number(o.overUnder) > 0 ? Number(o.overUnder) : undefined;
  const price = (s: "home" | "away") => o.moneyline?.[s]?.close?.odds ?? o.moneyline?.[s]?.open?.odds ?? o[`${s}TeamOdds`]?.moneyLine;
  return { total, homeSpread: spreadFromMoneyline({ home: price("home"), draw: o.drawOdds?.moneyLine, away: price("away") }, total) ?? 0 };
}

function espnSpread(details: string | undefined, home: string, away: string): number {
  if (!details) return 0;
  if (/EVEN|PK/i.test(details)) return 0;
  const m = /^([A-Z]{2,4})\s+([-+]?\d+(?:\.\d+)?)$/.exec(details.trim());
  if (!m) return 0;
  if (m[1] === home) return Number(m[2]);
  if (m[1] === away) return -Number(m[2]);
  return 0;
}

function hex(c: string | undefined, fallback: string) {
  return c && /^[0-9a-f]{6}$/i.test(c) ? `#${c}` : fallback;
}

const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** White text sits on these colours, so a very light one won't do. */
const luma = (c: string) => { const [r, g, b] = rgb(c); return 0.299 * r + 0.587 * g + 0.114 * b; };
/** The page is nearly black, so navy and black kits are lifted until a chart line in them shows. */
const lift = (c: string) => (luma(c) >= 60 ? c : `#${rgb(c).map((v) => Math.round(v + (255 - v) * 0.35).toString(16).padStart(2, "0")).join("")}`);
const close = (a: string, b: string) => rgb(a).reduce((s, v, i) => s + Math.abs(v - rgb(b)[i]), 0) < 90;

/** Two readable, distinguishable colours. Many soccer clubs list white, often both sides of a match. */
function teamColors(h: any, a: any): [string, string] {
  const pick = (t: any, fallback: string, not?: string) =>
    [hex(t.color, ""), hex(t.alternateColor, "")].find((c) => c && luma(c) <= 185 && !(not && close(c, not))) ?? (not && close(fallback, not) ? "#0e7490" : fallback);
  const home = pick(h, "#7c3aed");
  return [lift(home), lift(pick(a, "#b45309", home))];
}

/** Calendar date in US Eastern time (YYYYMMDD), as the scoreboards count days. */
function etDate(ts: number): string {
  return new Date((ts - 5 * 3600) * 1000).toISOString().slice(0, 10).replace(/-/g, "");
}

async function espnGames(sport: Sport, date?: string): Promise<GameView[]> {
  // A scoreboard two or more days old no longer changes.
  const old = !!date && date < etDate(Date.now() / 1000 - 2 * 86_400);
  const key = `espn:${sport}:${date ?? "today"}`;
  // Pages with nothing under way or about to start can wait a minute.
  const last = cache.get(key)?.v as GameView[] | undefined;
  const quiet = isSoccer(sport) && !!last && !last.some((g) => g.status === "live" || (g.status === "scheduled" && g.startTs - Date.now() / 1000 < 600));
  const ttl = old ? 3_600_000 : quiet ? 60_000 : date && !isSoccer(sport) ? 30_000 : 4000;
  return cached(key, ttl, async () => {
    const r = await fetch(date ? `${espnUrl(sport)}?dates=${date}` : espnUrl(sport), { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`scoreboard unavailable (${r.status})`);
    const j = await r.json();
    // Soccer crests have versions drawn for dark backgrounds, but not every club has one.
    const crests = new Map<string, string>();
    if (isSoccer(sport)) {
      const urls = new Set<string>();
      for (const e of j.events ?? []) for (const t of e.competitions?.[0]?.competitors ?? []) if (t.team?.logo) urls.add(t.team.logo);
      await Promise.all([...urls].map(async (u) => crests.set(u, await darkCrest(u))));
    }
    return (j.events ?? []).map((e: any): GameView => {
      const c = e.competitions[0];
      const h = c.competitors.find((t: any) => t.homeAway === "home");
      const a = c.competitors.find((t: any) => t.homeAway === "away");
      const st = e.status;
      const state = st.type.state;
      const status = /POSTPONED|CANCEL/.test(st.type.name) ? "cancelled" : state === "post" ? "final" : state === "in" ? "live" : "scheduled";
      const soccer = isSoccer(sport);
      const { homeSpread, total } = soccer
        ? soccerLine(c.odds?.[0])
        : { homeSpread: espnSpread(c.odds?.[0]?.details, h.team.abbreviation, a.team.abbreviation), total: undefined };
      const clockSecs = soccer ? soccerHalfLeft(Number(st.period ?? 0), Number(st.clock ?? 0)) : Number(st.clock ?? 0);
      const [homeColor, awayColor] = soccer ? teamColors(h.team, a.team) : [hex(h.team.color, "#7c3aed"), hex(a.team.color, "#f59e0b")];
      const logo = (u?: string) => (u && crests.get(u)) ?? u;
      const homeScore = Number(h.score ?? 0);
      const awayScore = Number(a.score ?? 0);
      const p = status === "scheduled"
        ? pregameHomeProb(sport, homeSpread, total)
        : homeWinProb({ sport, homeScore, awayScore, secsLeft: secondsRemaining(sport, Number(st.period ?? 0), clockSecs), homeSpread, total, final: status === "final" });
      return {
        gameId: String(e.id), sport, home: displayAbbr(sport, h.team.abbreviation), away: displayAbbr(sport, a.team.abbreviation),
        homeName: h.team.shortDisplayName ?? h.team.name, awayName: a.team.shortDisplayName ?? a.team.name,
        homeLogo: logo(h.team.logo), awayLogo: logo(a.team.logo), startTs: Math.floor(Date.parse(e.date) / 1000),
        status, period: Number(st.period ?? 0), clock: soccer && status === "live" ? (/HALF/.test(st.type.name) ? "Halftime" : st.displayClock) : (st.type.shortDetail ?? st.displayClock), clockSecs,
        homeScore, awayScore, homeSpread, fairBps: Math.round(p * 10_000),
        homeColor, awayColor,
        homeRecord: h.records?.[0]?.summary, awayRecord: a.records?.[0]?.summary,
        homeLines: (h.linescores ?? []).map((l: any) => Number(l.value ?? 0)),
        awayLines: (a.linescores ?? []).map((l: any) => Number(l.value ?? 0)),
        lastPlay: c.situation?.lastPlay?.text, broadcast: c.broadcasts?.[0]?.names?.[0],
        venue: c.venue?.fullName, detail: st.type.detail,
      };
    });
  });
}

// ---------- chain ----------
export function conn(cluster: Cluster) {
  return new Connection(getClusterConfig(cluster).rpc, "confirmed");
}

export function gamePda(cluster: Cluster, feedAuthority: PublicKey, gameId: string): PublicKey {
  const cfg = getClusterConfig(cluster);
  const program = new PublicKey(cfg.scoreFeedProgram);
  const feed = PublicKey.findProgramAddressSync([Buffer.from("feed"), feedAuthority.toBuffer()], program)[0];
  const id = Buffer.alloc(8);
  id.writeBigUInt64LE(BigInt(gameId));
  return PublicKey.findProgramAddressSync([Buffer.from("game"), feed.toBuffer(), id], program)[0];
}

/** Authority of the Vantline feed (the keeper wallet). Game accounts are PDAs under it. */
const FEED_AUTHORITY = new PublicKey(process.env.SCOREFEED_AUTHORITY ?? "3LpS3ZUAS1xuQxhLygtGgti6cB7uj4dQQrYnyjg3WuwB");

type SfRec = { pubkey: string; gameId: string; market: string; g: any };

/**
 * ScoreFeed Game accounts for the given ESPN game ids. Addresses are derived, then read in one
 * batch (public RPCs heavily rate-limit getProgramAccounts).
 */
async function scoreFeedGames(cluster: Cluster, gameIds: string[]): Promise<SfRec[]> {
  const cfg = getClusterConfig(cluster);
  if (gameIds.length === 0) return [];
  const ids = [...gameIds].sort();
  return cached(`sf:${cfg.scoreFeedCluster}:${ids.join(",")}`, 5000, async () => {
    const c = conn(cfg.scoreFeedCluster);
    const pdas = ids.map((id) => gamePda(cfg.scoreFeedCluster, FEED_AUTHORITY, id));
    const out: SfRec[] = [];
    for (let i = 0; i < pdas.length; i += 100) {
      const infos = await c.getMultipleAccountsInfo(pdas.slice(i, i + 100));
      infos.forEach((info, j) => {
        if (!info) return;
        const g: any = camel(coder.decode("Game" as any, info.data));
        out.push({ pubkey: pdas[i + j].toBase58(), gameId: ids[i + j], market: g.market.toBase58(), g });
      });
    }
    return out;
  });
}

/** Feed totals kept by the program itself. */
async function feedTotals(cluster: Cluster): Promise<{ games: number; updates: number } | null> {
  const cfg = getClusterConfig(cluster);
  return cached(`feed:${cfg.scoreFeedCluster}`, 30_000, async () => {
    const program = new PublicKey(cfg.scoreFeedProgram);
    const feed = PublicKey.findProgramAddressSync([Buffer.from("feed"), FEED_AUTHORITY.toBuffer()], program)[0];
    const info = await conn(cfg.scoreFeedCluster).getAccountInfo(feed);
    if (!info) return null;
    const f: any = camel(coder.decode("Feed" as any, info.data));
    return { games: num(f.games), updates: num(f.updates) };
  });
}

/** Mainnet markets opened by the Vantline mainnet keeper, keyed by name. */
async function keeperMarkets(cluster: Cluster): Promise<Map<string, string>> {
  const cfg = getClusterConfig(cluster);
  const keeper = process.env.NEXT_PUBLIC_MAINNET_KEEPER_PUBKEY;
  if (cluster !== "mainnet" || !keeper) return new Map();
  return cached(`km:${cluster}`, 30_000, async () => {
    const client = PmAmmClient.readOnly(conn(cluster), new PublicKey(cfg.pmAmmProgram), new PublicKey(cfg.usdcMint));
    const all = await (client.program.account as any).market.all([{ memcmp: { offset: 8, bytes: keeper } }]);
    const m = new Map<string, string>();
    for (const { publicKey, account } of all) m.set(Buffer.from(account.name).toString("utf8").replace(/\0+$/, ""), publicKey.toBase58());
    return m;
  });
}

/** Every pool the keeper is asked to settle, by game id. Pools with unfair terms are left out later. */
async function poolVaults(cluster: Cluster): Promise<{ address: string; gameId: string; a: any }[]> {
  const cfg = getClusterConfig(cluster);
  if (!cfg.pools) return [];
  return cached(`pools:${cluster}`, 6000, async () => {
    const client = PmAmmClient.readOnly(conn(cluster), new PublicKey(cfg.pmAmmProgram), new PublicKey(cfg.usdcMint));
    const all = await (client.program.account as any).betVault.all([{ memcmp: { offset: 40, bytes: cfg.keeper } }]);
    return all.flatMap(({ publicKey, account }: any) => {
      const gameId = poolGameId(Buffer.from(account.name).toString("utf8").replace(/\0+$/, ""));
      return gameId ? [{ address: publicKey.toBase58(), gameId, a: account }] : [];
    });
  });
}

function poolsFor(cluster: Cluster, g: GameView, vaults: Awaited<ReturnType<typeof poolVaults>>): PoolView[] {
  const cfg = getClusterConfig(cluster);
  return vaults
    .filter(({ gameId, a }) => gameId === g.gameId && !poolProblem(
      {
        resolver: a.resolver.toBase58(), collateralMint: a.collateralMint.toBase58(), commitEndTs: num(a.commitEndTs), marketEndTs: num(a.marketEndTs),
        lpBps: num(a.lpBps), allowlistLen: num(a.allowlistLen), voidGraceSecs: num(a.voidGraceSecs),
      },
      { keeper: cfg.keeper, usdcMint: cfg.usdcMint, startTs: g.startTs, sport: g.sport },
    ))
    .map(({ address, a }): PoolView => ({
      address, homeUsdc: num(a.yesTotal) / 1e6, awayUsdc: num(a.noTotal) / 1e6, commitEndTs: num(a.commitEndTs),
      launched: a.launched, refunding: a.refunding, settled: a.settled, voided: a.voided,
      winner: num(a.winningSide) === 1 ? "home" : num(a.winningSide) === 2 ? "away" : null,
    }))
    // Everyone is sent to the same pool: the biggest, then a fixed order.
    .sort((x, y) => y.homeUsdc + y.awayUsdc - (x.homeUsdc + x.awayUsdc) || (x.address < y.address ? -1 : 1));
}

async function markets(cluster: Cluster, addrs: string[]): Promise<Map<string, MarketView>> {
  const out = new Map<string, MarketView>();
  if (addrs.length === 0) return out;
  const cfg = getClusterConfig(cluster);
  const client = PmAmmClient.readOnly(conn(cluster), new PublicKey(cfg.pmAmmProgram), new PublicKey(cfg.usdcMint));
  const accts: any[] = await cached(`mk:${cluster}:${addrs.join(",")}`, 4000, () => (client.program.account as any).market.fetchMultiple(addrs.map((a) => new PublicKey(a))));
  accts.forEach((m: any, i: number) => {
    if (!m) return;
    const s = marketState(m);
    out.set(addrs[i], {
      address: addrs[i],
      priceBps: Math.round(s.price * 10_000),
      endTs: m.endTs.toNumber(),
      resolved: s.resolved,
      winner: s.winner === "yes" ? "home" : s.winner === "no" ? "away" : null,
      secondsLeft: s.secondsLeft,
      poolUsdc: s.resolved ? 0 : (s.lEff * phi(phiInv(Math.min(0.999, Math.max(0.001, s.price))))) / 1e6, // V(P) = L_eff * phi(Phi^-1(P))
    });
  });
  return out;
}

export function marketName(g: { home: string; away: string; sport: Sport; startTs: number }): string {
  const date = new Date(g.startTs * 1000 - 5 * 3600_000).toISOString().slice(5, 10).replace("-", "/");
  // The keeper names markets with ESPN's raw codes; undo the display-only renames.
  const raw = (a: string) => (a === "NOP" || a === "NOS" ? "NO" : a);
  return `${raw(g.home)} beats ${raw(g.away)}? ${g.sport.toUpperCase()} ${date}`.slice(0, 64);
}

/** Scoreboards for a day. Without a date: the current slate, plus tomorrow's soccer, whose markets open a day early. */
async function slate(sports: Sport[], date?: string): Promise<GameView[]> {
  const now = Date.now() / 1000;
  const pages = sports.flatMap((s): [Sport, string | undefined][] =>
    date || !isSoccer(s) ? [[s, date]] : [[s, etDate(now)], [s, etDate(now + 86_400)]],
  );
  const got = await Promise.allSettled(pages.map(([s, d]) => espnGames(s, d)));
  // One league being unavailable must not take the others down.
  const failed = got.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
  if (failed && got.every((r) => r.status === "rejected")) throw failed.reason;
  return got.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

export async function listGames(cluster: Cluster, sports: Sport[] = ALL_SPORTS, date?: string): Promise<GameView[]> {
  return withChain(cluster, await slate(sports, date));
}

/**
 * Today's slate plus the last `days` days. The scoreboard drops finished games once it moves to a
 * new day, but people still need to find and claim their positions in them.
 */
export async function listRecentGames(cluster: Cluster, days = 7): Promise<GameView[]> {
  const now = Date.now() / 1000;
  const dates = Array.from({ length: days }, (_, i) => etDate(now - (i + 1) * 86_400));
  const sports = ALL_SPORTS;
  const today = await slate(sports);
  const past = await Promise.all(sports.flatMap((s) => dates.map((d) => espnGames(s, d).catch(() => [] as GameView[]))));
  const byId = new Map([...past.flat(), ...today].map((g) => [g.gameId, g]));
  return withChain(cluster, [...byId.values()]);
}

/** One game by id, including past ones: its score account says which day to look up. */
export async function findGame(cluster: Cluster, id: string): Promise<GameView | null> {
  if (!/^\d{1,18}$/.test(id)) return null;
  const now = (await listGames(cluster)).find((g) => g.gameId === id);
  if (now) return now;
  const rec = (await scoreFeedGames(cluster, [id]))[0];
  if (!rec) return null;
  const sport = sportFromCode(num(rec.g.sport));
  return (await listGames(cluster, [sport], etDate(num(rec.g.startTs)))).find((g) => g.gameId === id) ?? null;
}

async function withChain(cluster: Cluster, source: GameView[]): Promise<GameView[]> {
  const games = structuredClone(source);
  const [sf, km, vaults] = await Promise.all([
    scoreFeedGames(cluster, games.map((g) => g.gameId)).catch((e) => (console.error("scorefeed read failed:", e?.message ?? e), [] as SfRec[])),
    keeperMarkets(cluster).catch(() => new Map<string, string>()),
    poolVaults(cluster).catch((e) => (console.error("pool read failed:", String(e?.message ?? e).slice(0, 80)), [])),
  ]);
  const byId = new Map(sf.map((x) => [x.gameId, x]));
  const marketAddrs: string[] = [];
  for (const g of games) {
    const rec = byId.get(g.gameId);
    if (rec) {
      g.gamePda = rec.pubkey;
      g.onchain = {
        seq: num(rec.g.seq), homeScore: num(rec.g.homeScore), awayScore: num(rec.g.awayScore), fairBps: num(rec.g.fairBps),
        sources: num(rec.g.sources), updatedTs: num(rec.g.updatedTs), status: num(rec.g.status), finalTs: num(rec.g.finalTs),
      };
    }
    const addr = cluster === "devnet" ? (rec && rec.market !== PublicKey.default.toBase58() ? rec.market : undefined) : km.get(marketName(g));
    if (addr) marketAddrs.push(addr);
    (g as any)._m = addr;
  }
  const ms = await markets(cluster, marketAddrs).catch(() => new Map());
  for (const g of games) {
    const a = (g as any)._m;
    delete (g as any)._m;
    if (a && ms.has(a)) g.market = ms.get(a);
    const pools = poolsFor(cluster, g, vaults);
    if (pools.length) g.pools = pools;
  }
  const order = { live: 0, scheduled: 1, final: 2, cancelled: 3 } as const;
  return games.sort((a, b) => order[a.status] - order[b.status] || a.startTs - b.startTs);
}

/** "NO" (New Orleans) reads like the NO side of a market, so show a longer code. */
function displayAbbr(sport: string, abbr: string): string {
  if (abbr === "NO") return sport === "nfl" ? "NOS" : "NOP";
  return abbr;
}

// ---------- history: every on-chain update for a game, with proofs ----------
export interface HistoryItem {
  sig: string;
  ts: number;
  kind: "created" | "score" | "final" | "market" | "other";
  /** The keeper's signature inside the record. */
  memoSig?: string;
  seq?: number;
  period?: number;
  clockMs?: number;
  homeScore?: number;
  awayScore?: number;
  fairBps?: number;
  sources?: number;
  shield?: { dir: string; in: number; pb: number; pa: number; fair: number; cap: number };
}

const histStore = new Map<string, Map<string, HistoryItem>>();
/** Games whose every transaction has been read. */
const histComplete = new Set<string>();
/** Until when to leave old-transaction lookups alone, after the RPC turned one down. */
let backfillPausedUntil = 0;

/** Records from before this moment were written unsigned. Later ones count only with the keeper's signature. */
const SIGNED_SINCE = 1796338800;

function fromMemo(sig: string, ts: number, memo: string | null | undefined, keeper: string): HistoryItem | null {
  const parsed = parseMemo(memo);
  if (!parsed || (ts >= SIGNED_SINCE && !signedBy(parsed, keeper))) return null;
  const j = parsed.record;
  if (j.v !== 2) return null;
  const item: HistoryItem = { sig, ts, memoSig: parsed.sig, kind: j.final ? "final" : "score", seq: num(j.seq), homeScore: num(j.h), awayScore: num(j.a), sources: num(j.src) };
  if (j.final) item.fairBps = item.homeScore! > item.awayScore! ? 10_000 : 0;
  else Object.assign(item, { period: num(j.p), clockMs: num(j.c), fairBps: num(j.f) });
  if (j.shield) item.shield = { dir: j.dir, in: num(j.in), pb: num(j.pb), pa: num(j.pa), fair: num(j.fair), cap: num(j.cap) };
  return item;
}

function fromLogs(sig: string, ts: number, logs: string[]): HistoryItem {
  const item: HistoryItem = { sig, ts, kind: "other" };
  for (const l of logs) {
    if (l.startsWith("Program data: ")) {
      const ev = events.decode(l.slice("Program data: ".length));
      if (!ev) continue;
      const d: any = camel(ev.data as any);
      if (ev.name === "scoreUpdated" || ev.name === "ScoreUpdated") {
        Object.assign(item, { kind: "score", seq: num(d.seq), period: num(d.period), clockMs: num(d.clockMs), homeScore: num(d.homeScore), awayScore: num(d.awayScore), fairBps: num(d.fairBps), sources: num(d.sources) });
      } else if (ev.name === "gameFinal" || ev.name === "GameFinal") {
        Object.assign(item, { kind: "final", seq: num(d.seq), homeScore: num(d.homeScore), awayScore: num(d.awayScore), fairBps: num(d.homeScore) > num(d.awayScore) ? 10_000 : 0 });
      } else if (ev.name === "gameCreated" || ev.name === "GameCreated") {
        item.kind = "created";
      }
    }
    const memo = /Memo \(len \d+\): "vantline:(.*)"$/.exec(l);
    if (memo) {
      try {
        const j = JSON.parse(memo[1].replace(/\\"/g, '"'));
        if (j.shield) item.shield = j;
      } catch {}
    }
  }
  if (item.kind === "other" && logs.some((l) => l.includes("Instruction: SetMarket"))) item.kind = "market";
  return item;
}

export async function gameHistory(cluster: Cluster, gamePdaStr: string, ttlMs = 12_000): Promise<HistoryItem[]> {
  const cfg = getClusterConfig(cluster);
  return cached(`hist:${gamePdaStr}`, ttlMs, async () => {
    const c = conn(cfg.scoreFeedCluster);
    const sigs = await c.getSignaturesForAddress(new PublicKey(gamePdaStr), { limit: 250 });
    const known = histStore.get(gamePdaStr) ?? new Map<string, HistoryItem>();
    histStore.set(gamePdaStr, known);
    // Only fetch transactions we haven't parsed before (public RPCs rate-limit getTransaction).
    // Oldest first, so a copy of a record never replaces the original.
    const copies = new Set([...known.values()].map((x) => x.memoSig).filter(Boolean));
    const fresh = sigs.filter((s) => !s.err && !known.has(s.signature)).reverse();
    // v2 keeper memos carry the whole update, and getSignaturesForAddress returns memo text,
    // so most of the history comes from this one call.
    const rest: typeof fresh = [];
    for (const s of fresh) {
      const item = fromMemo(s.signature, s.blockTime ?? 0, s.memo, cfg.keeper);
      if (item?.memoSig && copies.has(item.memoSig)) known.set(s.signature, { sig: s.signature, ts: s.blockTime ?? 0, kind: "other" });
      else if (item) (known.set(s.signature, item), copies.add(item.memoSig));
      else rest.push(s);
    }
    // Older or non-memo transactions (game creation, market link): a few per call, best effort.
    // They are optional, so they get no retries and never hold up the page.
    const once = new Connection(cfg.scoreFeedCluster === cluster ? cfg.rpc : getClusterConfig(cfg.scoreFeedCluster).rpc, {
      commitment: "confirmed",
      disableRetryOnRateLimit: true,
      fetch: (url, init) => fetch(url as any, { ...(init as any), signal: AbortSignal.timeout(4000) }) as any,
    });
    try {
      // A keyed RPC can take the whole backlog in one pass, so every server instance shows the same
      // totals. The public endpoint gets a few per call.
      const [max, step] = /api\.devnet\.solana\.com|api\.mainnet-beta\.solana\.com/.test(cfg.rpc) ? [15, 5] : [250, 25];
      for (let i = 0; i < Math.min(rest.length, max) && Date.now() > backfillPausedUntil; i += step) {
        const batch = rest.slice(i, i + step);
        const txs = await once.getTransactions(batch.map((s) => s.signature), { maxSupportedTransactionVersion: 0 });
        txs.forEach((tx, j) => {
          if (!tx) return;
          const sig = batch[j].signature;
          // Anyone can mention this account in a transaction. Only the keeper's own are records.
          if (tx.transaction.message.staticAccountKeys[0]?.toBase58() !== getClusterConfig(cfg.scoreFeedCluster).keeper) return void known.set(sig, { sig, ts: batch[j].blockTime ?? 0, kind: "other" });
          known.set(sig, fromLogs(sig, batch[j].blockTime ?? 0, tx.meta?.logMessages ?? []));
        });
      }
    } catch (e) {
      backfillPausedUntil = Date.now() + 60_000;
      console.warn("history tx fetch paused for 60s:", String((e as Error)?.message ?? e).slice(0, 80));
    }
    if (sigs.every((s) => s.err || known.has(s.signature))) histComplete.add(gamePdaStr);
    else histComplete.delete(gamePdaStr);
    return [...known.values()].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0) || a.ts - b.ts);
  });
}

// ---------- network stats: everything read from chain ----------
export interface NetworkStats {
  gamesOnChain: number;
  scoreUpdates: number;
  finals: number;
  marketsOpened: number;
  shieldRebalances: number;
  lvrRecapturedUsdc: number;
  liquidityUsdc: number;
  recent: { gameId: string; label: string; sig: string; ts: number; kind: HistoryItem["kind"]; capUsdc?: number }[];
  ts: number;
}

export async function networkStats(cluster: Cluster): Promise<NetworkStats> {
  return cached(`stats:${cluster}`, 60_000, async () => {
    const games = await listRecentGames(cluster).catch(() => [] as GameView[]);
    const [sf, totals] = await Promise.all([scoreFeedGames(cluster, games.map((g) => g.gameId)).catch(() => [] as SfRec[]), feedTotals(cluster).catch(() => null)]);
    const byId = new Map(games.map((g) => [g.gameId, g]));
    const withMarket = sf.filter((x) => x.market !== PublicKey.default.toBase58());
    const histories: { x: SfRec; h: HistoryItem[] }[] = [];
    // A few at a time: public RPCs reject bursts. A finished game that has been read in full is kept longer.
    for (let i = 0; i < sf.length; i += 8) {
      histories.push(...(await Promise.all(sf.slice(i, i + 8).map((x) =>
        gameHistory(cluster, x.pubkey, num(x.g.status) === 2 && histComplete.has(x.pubkey) ? 3_600_000 : 12_000).then((h) => ({ x, h })).catch(() => ({ x, h: [] as HistoryItem[] })),
      ))));
    }
    let scoreUpdates = 0, finals = 0, shieldRebalances = 0, cap = 0;
    const recent: NetworkStats["recent"] = [];
    for (const { x, h } of histories) {
      const g = byId.get(x.gameId);
      const label = g ? `${g.away} @ ${g.home}` : `${String.fromCharCode(...x.g.away).replace(/\0/g, "")} @ ${String.fromCharCode(...x.g.home).replace(/\0/g, "")}`;
      for (const it of h) {
        if (it.kind === "score") scoreUpdates++;
        if (it.kind === "final") finals++;
        if (it.shield) { shieldRebalances++; cap += it.shield.cap / 1e6; }
        if (it.kind !== "other") recent.push({ gameId: x.gameId, label, sig: it.sig, ts: it.ts, kind: it.kind, capUsdc: it.shield ? it.shield.cap / 1e6 : undefined });
      }
    }
    recent.sort((a, b) => b.ts - a.ts);
    return {
      gamesOnChain: Math.max(totals?.games ?? 0, sf.length),
      scoreUpdates: Math.max(totals?.updates ?? 0, scoreUpdates),
      finals,
      marketsOpened: withMarket.length,
      shieldRebalances,
      lvrRecapturedUsdc: cap,
      liquidityUsdc: games.reduce((s, g) => s + (g.market?.poolUsdc ?? 0), 0),
      recent: recent.slice(0, 30),
      ts: Date.now(),
    };
  });
}
