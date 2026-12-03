/**
 * One-time setup, run by a person in a terminal:  npx tsx src/setup-hosting.ts
 *
 *  1. Asks for a Helius RPC URL or API key (not shown while typing) and checks it on devnet.
 *  2. Saves it for the keeper in keys/devnet.env, which git ignores, and as a secret in Vercel.
 *  3. Makes a devnet-only fee sponsor wallet, moves 0.5 devnet SOL into it from the keeper, and
 *     stores its key as a secret in Vercel. /api/fees uses it to give new test wallets fee money.
 *
 * Nothing here touches mainnet funds.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Connection, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
// keys/ lives in the main checkout, also when this runs from a git worktree.
const ROOT = dirname(resolve(__dirname, execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: __dirname, encoding: "utf8" }).trim()));

/** Reads one line without showing it: each character appears as a star. Ctrl+V and right-click paste both work. */
function askHidden(question: string): Promise<string> {
  const input = process.stdin;
  process.stdout.write(question);
  input.setRawMode?.(true);
  input.setEncoding("utf8");
  input.resume();
  let text = "";
  return new Promise((done) => {
    const add = (s: string) => {
      const clean = s.replace(/[^!-~]/g, "");
      text += clean;
      process.stdout.write("*".repeat(clean.length));
    };
    const onData = (chunk: string) => {
      // Terminals wrap pasted text in ESC[200~ and ESC[201~.
      const esc = String.fromCharCode(27);
      for (const ch of chunk.replaceAll(esc + "[200~", "").replaceAll(esc + "[201~", "")) {
        const code = ch.charCodeAt(0);
        if (code === 3) process.exit(130);
        if (code === 22) {
          // Ctrl+V arrived as a key press, so paste what is on the clipboard.
          const r = spawnSync("powershell.exe", ["-NoProfile", "-Command", "Get-Clipboard -Raw"], { encoding: "utf8" });
          add((r.stdout ?? "").trim());
        } else if (code === 13 || code === 10) {
          if (!text) continue;
          input.off("data", onData);
          input.setRawMode?.(false);
          input.pause();
          console.log();
          return done(text);
        } else if (code === 127 || code === 8) {
          if (text) process.stdout.write("\b \b");
          text = text.slice(0, -1);
        } else add(ch);
      }
    };
    input.on("data", onData);
  });
}

function vercelSecret(name: string, value: string) {
  const r = spawnSync(`vercel env add ${name} production --force --sensitive --yes`, { cwd: ROOT, input: value, shell: true, encoding: "utf8" });
  if (r.status !== 0) {
    const why = `${r.stderr ?? ""}${r.stdout ?? ""}`.replaceAll(value, "***").trim().split("\n").slice(-3).join("\n");
    throw new Error(`Vercel refused ${name}:\n${why}`);
  }
  console.log(`  saved ${name} in Vercel (production)`);
}

const load = (path: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8"))));

async function main() {
  let key: string | undefined;
  while (!key) {
    const pasted = await askHidden("Paste your Helius RPC URL or API key (stars will appear), then press Enter: ");
    key = /api-key=([0-9a-f-]{36})/i.exec(pasted)?.[1] ?? /^[0-9a-f-]{36}$/i.exec(pasted)?.[0];
    if (!key) console.log("That isn't a Helius URL or key. Click the copy icon next to RPC URL in Helius, then paste again.");
  }
  const devnet = `https://devnet.helius-rpc.com/?api-key=${key}`;
  const c = new Connection(devnet, "confirmed");
  const genesis = await c.getGenesisHash().catch(() => "");
  if (genesis !== DEVNET_GENESIS) throw new Error("Helius didn't accept this key on devnet. Check the key and try again.");
  console.log("Helius key works on devnet.");

  const envFile = join(ROOT, "keys", "devnet.env");
  const others = existsSync(envFile) ? readFileSync(envFile, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("DEVNET_RPC=")) : [];
  writeFileSync(envFile, [...others, `DEVNET_RPC='${devnet}'`, ""].join("\n"));
  console.log("  saved for the keeper in keys/devnet.env");
  vercelSecret("DEVNET_RPC", devnet);

  const sponsorFile = join(ROOT, "keys", "sponsor-devnet.json");
  if (!existsSync(sponsorFile)) writeFileSync(sponsorFile, JSON.stringify([...Keypair.generate().secretKey]));
  const sponsor = load(sponsorFile);
  if ((await c.getBalance(sponsor.publicKey)) < 0.2 * LAMPORTS_PER_SOL) {
    const keeper = load(join(ROOT, "keys", "keeper-devnet.json"));
    const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: keeper.publicKey, toPubkey: sponsor.publicKey, lamports: 0.5 * LAMPORTS_PER_SOL }));
    await sendAndConfirmTransaction(c, tx, [keeper]);
    console.log("  moved 0.5 devnet SOL to the fee sponsor");
  }
  console.log(`Fee sponsor wallet (devnet): ${sponsor.publicKey.toBase58()}`);
  vercelSecret("DEVNET_SPONSOR_KEY", JSON.stringify([...sponsor.secretKey]));
  console.log("\nAll set. The site picks this up on its next deployment.");
}

main().catch((e) => {
  console.error(`\nStopped: ${e.message}`);
  process.exit(1);
});
