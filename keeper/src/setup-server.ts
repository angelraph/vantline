/**
 * Moves the devnet keeper from this computer to GitHub Actions (.github/workflows/keeper.yml).
 *
 *   npx tsx src/setup-server.ts --github    # once, by a person: stores the keys and RPC as repository secrets
 *   npx tsx src/setup-server.ts --cutover   # stops the keeper here, uploads its state, starts it on GitHub
 *   npx tsx src/setup-server.ts --back      # stops it on GitHub; restart run-devnet.sh here afterwards
 *
 * Secrets never print. The state on the keeper-state branch is encrypted with STATE_KEY,
 * kept in keys/state-key.txt (git ignores keys/), because it holds the Rewind answers.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = dirname(resolve(__dirname, execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: __dirname, encoding: "utf8" }).trim()));
const REPO = "angelraph/vantline";
const KEY_FILES = ["keeper-devnet.json", "rewind-devnet.json", "keeper-mainnet.json"];
const DATA_FILES = ["games-devnet.json", "pools-devnet.json", "games-mainnet.json", "pools-mainnet.json", "rewind-devnet.json", "rewind-library.json", "rewind-own-wallets.json", "lpshare-devnet.json"];
const OPENSSL = process.platform === "win32" ? "C:/Program Files/Git/usr/bin/openssl.exe" : "openssl";
const arg = (n: string) => process.argv.includes(`--${n}`);

const pick = (dir: string, names: string[]) =>
  Object.fromEntries(names.filter((n) => existsSync(join(dir, n))).map((n) => [n, readFileSync(join(dir, n), "utf8")]));

function gh(args: string[], input?: string, hide?: string) {
  const r = spawnSync("gh", args, { cwd: ROOT, input, encoding: "utf8" });
  if (r.status !== 0) {
    const why = `${r.stderr ?? ""}${r.stdout ?? ""}`;
    throw new Error(`gh ${args.slice(0, 3).join(" ")} failed: ${(hide ? why.replaceAll(hide, "***") : why).trim().split("\n").slice(-2).join(" ")}`);
  }
  return r.stdout;
}

function stateKey(): string {
  const f = join(ROOT, "keys", "state-key.txt");
  if (!existsSync(f)) writeFileSync(f, randomBytes(32).toString("hex"), { mode: 0o600 });
  return readFileSync(f, "utf8").trim();
}

function secrets() {
  const keys = pick(join(ROOT, "keys"), KEY_FILES);
  if (!keys["keeper-devnet.json"]) throw new Error("keys/keeper-devnet.json is missing");
  // The bundle carries the keys and the Rewind library; live state goes to the encrypted branch.
  const data = pick(join(ROOT, "data"), ["rewind-library.json", "rewind-own-wallets.json"]);
  const bundle = gzipSync(JSON.stringify({ keys, data })).toString("base64");
  const env = readFileSync(join(ROOT, "keys", "devnet.env"), "utf8");
  const rpc = /^DEVNET_RPC=['"]?(.*?)['"]?$/m.exec(env)?.[1];
  if (!rpc) throw new Error("DEVNET_RPC is missing from keys/devnet.env");
  for (const [name, value] of [["VANTLINE_BUNDLE", bundle], ["STATE_KEY", stateKey()], ["DEVNET_RPC", rpc]] as const) {
    gh(["secret", "set", name, "--repo", REPO], value, value);
    console.log(`  stored ${name} as a repository secret`);
  }
}

function stopLaptopKeeper() {
  if (process.platform !== "win32") return;
  // The restart loop (run-devnet.sh) first, then the keeper itself.
  const ps = `Get-CimInstance Win32_Process | ? { $_.CommandLine -match 'run-devnet.sh' -or ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'main.ts --cluster devnet') } | % { Stop-Process -Id $_.ProcessId -Force; $_.ProcessId }`;
  const out = spawnSync("powershell.exe", ["-NoProfile", "-Command", ps], { encoding: "utf8" }).stdout.trim();
  console.log(out ? `  stopped the keeper on this computer (${out.split(/\s+/).length} processes)` : "  no keeper was running on this computer");
}

function pushState() {
  const dir = mkdtempSync(join(tmpdir(), "vt-state-"));
  try {
    const files = DATA_FILES.filter((n) => existsSync(join(ROOT, "data", n)));
    const tgz = execFileSync("tar", ["czf", "-", "-C", join(ROOT, "data"), ...files]);
    const enc = spawnSync(OPENSSL, ["enc", "-aes-256-cbc", "-pbkdf2", "-salt", "-pass", "env:STATE_KEY"], { input: tgz, env: { ...process.env, STATE_KEY: stateKey() } });
    if (enc.status !== 0) throw new Error("encrypting the state failed");
    const f = join(dir, "state.enc");
    writeFileSync(f, enc.stdout.toString("base64"));
    const git = (a: string[], input?: string) => execFileSync("git", a, { cwd: ROOT, input, encoding: "utf8" }).trim();
    const blob = git(["hash-object", "-w", f]);
    // Vercel deploys every pushed branch; this file tells it never to build this one (see run-ci.sh).
    const vj = git(["hash-object", "-w", "--stdin"], '{"git":{"deploymentEnabled":false},"ignoreCommand":"exit 0"}\n');
    const web = git(["mktree"], `100644 blob ${vj}\tvercel.json\n`);
    const apps = git(["mktree"], `040000 tree ${web}\tweb\n`);
    const tree = git(["mktree"], `040000 tree ${apps}\tapps\n100644 blob ${blob}\tstate.enc\n100644 blob ${vj}\tvercel.json\n`);
    const commit = execFileSync("git", ["commit-tree", tree, "-m", "keeper state"], {
      cwd: ROOT, encoding: "utf8",
      env: { ...process.env, GIT_AUTHOR_NAME: "vantline-keeper", GIT_AUTHOR_EMAIL: "keeper@vantline.invalid", GIT_COMMITTER_NAME: "vantline-keeper", GIT_COMMITTER_EMAIL: "keeper@vantline.invalid" },
    }).trim();
    git(["push", "-q", "-f", "origin", `${commit}:refs/heads/keeper-state`]);
    console.log(`  uploaded the encrypted state (${files.length} files) to the keeper-state branch`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The latest state saved by GitHub Actions, decrypted into data/ (overwrites the files it holds). */
function pullState() {
  execFileSync("git", ["fetch", "-q", "origin", "keeper-state"], { cwd: ROOT });
  const b64 = execFileSync("git", ["show", "origin/keeper-state:state.enc"], { cwd: ROOT, encoding: "utf8" });
  const dec = spawnSync(OPENSSL, ["enc", "-d", "-aes-256-cbc", "-pbkdf2", "-pass", "env:STATE_KEY"], { input: Buffer.from(b64, "base64"), env: { ...process.env, STATE_KEY: stateKey() } });
  if (dec.status !== 0) throw new Error("decrypting the state failed");
  execFileSync("tar", ["xzf", "-", "-C", join(ROOT, "data")], { input: dec.stdout });
  console.log("  restored the state from the keeper-state branch into data/");
}

if (arg("github")) secrets();
if (arg("cutover")) {
  stopLaptopKeeper();
  pushState();
  gh(["variable", "set", "KEEPER_ON", "--body", "1", "--repo", REPO]);
  gh(["workflow", "run", "keeper.yml", "--repo", REPO]);
  console.log("  keeper switched on in GitHub Actions; the first run starts in a minute");
}
if (arg("back")) {
  gh(["variable", "set", "KEEPER_ON", "--body", "0", "--repo", REPO]);
  const runs = JSON.parse(gh(["run", "list", "--workflow", "keeper.yml", "--repo", REPO, "--json", "databaseId,status", "--limit", "5"])) as { databaseId: number; status: string }[];
  for (const r of runs.filter((x) => x.status !== "completed")) gh(["run", "cancel", String(r.databaseId), "--repo", REPO]);
  pullState();
  console.log("  keeper stopped on GitHub and its state is back in data/. Start run-devnet.sh here again.");
}
if (!arg("github") && !arg("cutover") && !arg("back")) console.log("Use --github, --cutover or --back (see the top of this file).");
