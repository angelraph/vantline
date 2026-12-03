import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { getClusterConfig } from "@vantline/config";

export const dynamic = "force-dynamic";

/**
 * Devnet only: send a new test wallet enough SOL for fees when the faucet gave it USDC but no SOL.
 * Off unless DEVNET_SPONSOR_KEY (a devnet keypair as a JSON byte array) is set.
 */
const GIFT = 0.01 * LAMPORTS_PER_SOL;
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const sent = new Set<string>();

export async function POST(req: Request) {
  const key = process.env.DEVNET_SPONSOR_KEY;
  if (!key) return Response.json({ error: "fee sponsor is not configured" }, { status: 503 });
  let wallet: PublicKey;
  try {
    wallet = new PublicKey((await req.json()).wallet);
  } catch {
    return Response.json({ error: "invalid wallet" }, { status: 400 });
  }
  const id = wallet.toBase58();
  if (sent.has(id)) return Response.json({ error: "already funded" }, { status: 429 });
  sent.add(id);
  try {
    const cfg = getClusterConfig("devnet");
    const c = new Connection(cfg.rpc, "confirmed");
    if ((await c.getGenesisHash()) !== DEVNET_GENESIS) throw new Error("not devnet");
    // Holding faucet USDC means the wallet passed the faucet's own one-per-hour limit.
    const [sol, usdc] = await Promise.all([c.getBalance(wallet), c.getTokenAccountBalance(getAssociatedTokenAddressSync(new PublicKey(cfg.usdcMint), wallet))]);
    if (sol > 0 || Number(usdc.value.uiAmount ?? 0) < 10) return Response.json({ error: "only for new test wallets with USDC and no SOL" }, { status: 403 });
    const from = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(key)));
    const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: wallet, lamports: GIFT }));
    return Response.json({ signature: await sendAndConfirmTransaction(c, tx, [from]) });
  } catch (e: any) {
    sent.delete(id);
    console.error("fee sponsor:", String(e?.message ?? e).split("\n")[0]);
    return Response.json({ error: "could not send fees, try again" }, { status: 502 });
  }
}
