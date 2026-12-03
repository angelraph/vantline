/**
 * Makes the Rewind wallet (devnet) and tops it up with test SOL and test USDC from the keeper:
 *   npx tsx src/rewind-setup.ts [--sol 1] [--usdc 500]
 */
import { existsSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { getClusterConfig } from "@vantline/config";
import { loadKeypair } from "./chain";

const opt = (k: string, d: string) => (process.argv.includes(`--${k}`) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : d);
const ROOT = dirname(resolve(__dirname, execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: __dirname, encoding: "utf8" }).trim()));

async function main() {
  const cfg = getClusterConfig("devnet");
  const c = new Connection("https://api.devnet.solana.com", "confirmed");
  const file = join(ROOT, "keys", "rewind-devnet.json");
  if (!existsSync(file)) writeFileSync(file, JSON.stringify([...Keypair.generate().secretKey]));
  const to = loadKeypair(file).publicKey;
  const keeper = loadKeypair(join(ROOT, "keys", "keeper-devnet.json"));
  const mint = new PublicKey(cfg.usdcMint);
  const [from, dest] = [keeper.publicKey, to].map((o) => getAssociatedTokenAddressSync(mint, o));
  const tx = new Transaction().add(
    SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: to, lamports: Math.round(Number(opt("sol", "1")) * LAMPORTS_PER_SOL) }),
    createAssociatedTokenAccountIdempotentInstruction(keeper.publicKey, dest, to, mint),
    createTransferInstruction(from, dest, keeper.publicKey, Math.round(Number(opt("usdc", "500")) * 1e6)),
  );
  console.log(`rewind wallet ${to.toBase58()}`, await sendAndConfirmTransaction(c, tx, [keeper]));
}
main().catch((e) => (console.error(e.message), process.exit(1)));
