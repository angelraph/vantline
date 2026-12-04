/**
 * Moves the devnet keeper from this computer to a server. Run by a person in a terminal:
 *
 *   npx tsx src/setup-server.ts            # writes keys/server-bundle.txt
 *   npx tsx src/setup-server.ts --railway  # also stores it in the linked Railway service
 *
 * The bundle holds the keeper's and Rewind's devnet keys, the RPC settings and the saved state
 * (open games, pools, Rewind rounds, LP shares). It is a secret: it stays in keys/, which git ignores.
 * Stop the laptop keeper first, so its state is final and two keepers never run at once.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = dirname(resolve(__dirname, execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: __dirname, encoding: "utf8" }).trim()));
const KEY_FILES = ["keeper-devnet.json", "rewind-devnet.json"];
const DATA_FILES = ["games-devnet.json", "pools-devnet.json", "rewind-devnet.json", "rewind-library.json", "rewind-own-wallets.json", "lpshare-devnet.json"];

const pick = (dir: string, names: string[]) =>
  Object.fromEntries(names.filter((n) => existsSync(join(dir, n))).map((n) => [n, readFileSync(join(dir, n), "utf8")]));

const keys = pick(join(ROOT, "keys"), KEY_FILES);
if (!keys["keeper-devnet.json"]) throw new Error("keys/keeper-devnet.json is missing");
const data = pick(join(ROOT, "data"), DATA_FILES);
const bundle = gzipSync(JSON.stringify({ keys, data })).toString("base64");
const out = join(ROOT, "keys", "server-bundle.txt");
writeFileSync(out, bundle);
console.log(`Bundle: ${Object.keys(keys).length} keys, ${Object.keys(data).length} state files, ${bundle.length} characters -> ${out}`);

// RPC and other settings from keys/devnet.env, without printing them.
const env = existsSync(join(ROOT, "keys", "devnet.env"))
  ? Object.fromEntries(readFileSync(join(ROOT, "keys", "devnet.env"), "utf8").split(/\r?\n/).map((l) => /^([A-Z_]+)=['"]?(.*?)['"]?$/.exec(l)).filter(Boolean).map((m) => [m![1], m![2]]))
  : {};

if (process.argv.includes("--railway")) {
  const vars: Record<string, string> = { ...env, VANTLINE_BUNDLE: bundle, CLUSTER: "devnet", SPORTS: "nba,nfl,soccer", DATA_DIR: "/data/state", KEYS_DIR: "/data/keys" };
  for (const [k, v] of Object.entries(vars)) {
    const r = spawnSync("railway", ["variables", "--set", `${k}=${v}`, "--skip-deploys"], { cwd: ROOT, shell: true, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`Railway refused ${k}: ${(r.stderr || r.stdout).replaceAll(v, "***").trim().split("\n").slice(-2).join(" ")}`);
    console.log(`  set ${k} in Railway`);
  }
  console.log("Done. Deploy with: railway up --detach");
}
