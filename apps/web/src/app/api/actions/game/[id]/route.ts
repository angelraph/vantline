/**
 * Solana Action (Blink) for a live game market: renders in any Blink-aware wallet or on X.
 *   GET  -> card with live score + odds and buttons for each side
 *   POST -> unsigned transaction buying the chosen side with USDC
 */
import {
  ACTIONS_CORS_HEADERS,
  BLOCKCHAIN_IDS,
  createPostResponse,
  type ActionGetResponse,
  type ActionPostRequest,
} from "@solana/actions";
import { ComputeBudgetProgram, Connection, PublicKey, Transaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import { getClusterConfig, type Cluster } from "@vantline/config";
import { isSoccer } from "@vantline/model";
import { findGame, type GameView } from "@/lib/server/data";
import { minOutput, quoteSwap } from "@/lib/pm-amm-helpers";

export const dynamic = "force-dynamic";

const headers = (cluster: Cluster) => ({
  ...ACTIONS_CORS_HEADERS,
  "x-blockchain-ids": cluster === "mainnet" ? BLOCKCHAIN_IDS.mainnet : BLOCKCHAIN_IDS.devnet,
  "x-action-version": "2.4",
});

function clusterOf(req: Request): Cluster {
  return new URL(req.url).searchParams.get("cluster") === "mainnet" ? "mainnet" : "devnet";
}

/** Buying stops at the final whistle: after that the outcome is known. */
const isOpen = (g: GameView) => !!g.market && !g.market.resolved && g.market.secondsLeft > 0 && g.status !== "final" && g.status !== "cancelled";

const pct = (bps: number) => `${(bps / 100).toFixed(0)}%`;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cluster = clusterOf(req);
  const origin = new URL(req.url).origin;
  const g = await findGame(cluster, id).catch(() => null);
  if (!g) return Response.json({ message: "Game not found" }, { status: 404, headers: headers(cluster) });
  const price = g.market?.priceBps ?? g.fairBps;
  const score = g.status === "scheduled" ? (g.sport === "nba" ? "Tip-off soon" : "Kickoff soon") : `${g.away} ${g.awayScore} - ${g.homeScore} ${g.home} · ${g.clock}`;
  const base = `${origin}/api/actions/game/${id}?cluster=${cluster}`;
  const live = isOpen(g);
  const no = isSoccer(g.sport) ? `${g.away} or draw` : g.away;
  const body: ActionGetResponse = {
    type: "action",
    icon: `${origin}/api/og/game/${id}?cluster=${cluster}`,
    title: `${g.awayName} @ ${g.homeName} — live market`,
    description: `${score}. Market: ${g.home} ${pct(price)} / ${no} ${pct(10_000 - price)}. Fair (model): ${g.home} ${pct(g.fairBps)}. Prices move with every score on Solana${cluster === "devnet" ? " devnet (test USDC)" : ""}.`,
    label: live ? "Trade" : "Market closed",
    disabled: !live,
    links: {
      actions: [
        { type: "transaction", label: `${g.home} wins · $5`, href: `${base}&side=home&amount=5` },
        { type: "transaction", label: `${isSoccer(g.sport) ? no : `${g.away} wins`} · $5`, href: `${base}&side=away&amount=5` },
        {
          type: "transaction",
          label: "Buy",
          href: `${base}&side={side}&amount={amount}`,
          parameters: [
            { type: "select", name: "side", label: "Team", required: true, options: [{ label: g.home, value: "home" }, { label: no, value: "away" }] },
            { type: "number", name: "amount", label: "USDC amount", required: true, min: 1, max: 500 },
          ],
        },
      ],
    },
  };
  return Response.json(body, { headers: headers(cluster) });
}

export const OPTIONS = async (req: Request) => new Response(null, { headers: headers(clusterOf(req)) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const cluster = clusterOf(req);
  const url = new URL(req.url);
  try {
    const side = url.searchParams.get("side") === "away" ? "away" : "home";
    const amount = Number(url.searchParams.get("amount") ?? 5);
    if (!(amount >= 1 && amount <= 500)) throw new Error("Amount must be between 1 and 500 USDC");
    const { account } = (await req.json()) as ActionPostRequest;
    const user = new PublicKey(account);

    const g = await findGame(cluster, id);
    if (!g?.market || !isOpen(g)) throw new Error("No open market for this game");
    const cfg = getClusterConfig(cluster);
    const connection = new Connection(cfg.rpc, "confirmed");
    const client = PmAmmClient.readOnly(connection, new PublicKey(cfg.pmAmmProgram), new PublicKey(cfg.usdcMint));
    const market = new PublicKey(g.market.address);
    const m = await client.fetchMarket(market);
    if (!m) throw new Error("Market not found");

    const direction = side === "home" ? "usdcToYes" : "usdcToNo";
    const amountIn = Math.round(amount * 1_000_000);
    const q = quoteSwap(m, direction, amountIn);
    const tx = new Transaction();
    tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }));
    for (const mint of [client.yesMint(market), client.noMint(market)]) {
      tx.add(createAssociatedTokenAccountIdempotentInstruction(user, getAssociatedTokenAddressSync(mint, user), user, mint));
    }
    tx.add(await client.ix.swap({ signer: user, market, direction, amountIn, minOutput: minOutput(q, 200), creatorAuthority: m.authority }));
    tx.feePayer = user;
    tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;

    const payload = await createPostResponse({
      fields: {
        type: "transaction",
        transaction: tx,
        message: `Buying ${side === "home" ? g.home : isSoccer(g.sport) ? `${g.away} or draw` : g.away} with ${amount} USDC (2% pm-AMM fee included).`,
      },
    });
    return Response.json(payload, { headers: headers(cluster) });
  } catch (e: any) {
    return Response.json({ message: e?.message ?? "Failed to build transaction" }, { status: 400, headers: headers(cluster) });
  }
}
