import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The pm-AMM SDK is ESM that imports named exports from a CommonJS package (@anchor-lang/core).
    // Node's own loader refuses that on Linux, so let Vite transform the SDK instead.
    server: { deps: { inline: ["@pm-amm/sdk"] } },
  },
});
