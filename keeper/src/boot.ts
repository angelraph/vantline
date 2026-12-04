/**
 * Runs before the keeper on a server. VANTLINE_BUNDLE (made by src/setup-server.ts) carries the
 * keys and the saved state from the laptop as one gzipped, base64 JSON value. Files that already
 * exist on the volume are never overwritten, so a restart keeps the server's own newer state.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

const data = process.env.DATA_DIR ?? "/data/state";
const keys = process.env.KEYS_DIR ?? "/data/keys";
const raw = process.env.VANTLINE_BUNDLE;
if (raw) {
  const bundle = JSON.parse(gunzipSync(Buffer.from(raw, "base64")).toString("utf8")) as { keys: Record<string, string>; data: Record<string, string> };
  for (const [dir, files] of [[keys, bundle.keys], [data, bundle.data]] as const) {
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      if (name.includes("/") || name.includes("\\")) continue;
      const f = join(dir, name);
      if (existsSync(f)) continue;
      writeFileSync(f, text, { mode: 0o600 });
      console.log(`boot: wrote ${dir === keys ? "key" : "state"} ${name}`);
    }
  }
}
