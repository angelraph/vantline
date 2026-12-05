import { getClusterConfig } from "@vantline/config";

export const dynamic = "force-dynamic";

/**
 * Mainnet JSON-RPC for the browser. Free public endpoints refuse browsers or token balance
 * lookups, so the site sends its mainnet calls here and the server forwards them to its own
 * RPC (whose key never reaches the browser). Only the methods the site uses are passed on.
 */
const ALLOWED = new Set([
  "getAccountInfo", "getMultipleAccounts", "getBalance", "getTokenAccountBalance", "getTokenAccountsByOwner",
  "getLatestBlockhash", "isBlockhashValid", "getFeeForMessage", "getMinimumBalanceForRentExemption",
  "getRecentPrioritizationFees", "getSlot", "getBlockHeight", "getEpochInfo", "getVersion", "getGenesisHash",
  "getSignatureStatuses", "getSignaturesForAddress", "getTransaction", "simulateTransaction", "sendTransaction",
  "getProgramAccounts", "getHealth",
]);
const MAX_BODY = 1_500_000;

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > MAX_BODY) return Response.json({ error: "request too large" }, { status: 413 });
  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ jsonrpc: "2.0", error: { code: -32700, message: "parse error" }, id: null }, { status: 400 });
  }
  const calls = Array.isArray(body) ? body : [body];
  if (calls.length === 0 || calls.length > 50) return Response.json({ error: "batch size" }, { status: 400 });
  const bad = calls.find((c) => !c || !ALLOWED.has(c.method));
  if (bad) {
    return Response.json({ jsonrpc: "2.0", error: { code: -32601, message: `method not available: ${String(bad?.method)}` }, id: bad?.id ?? null }, { status: 403 });
  }
  try {
    const r = await fetch(getClusterConfig("mainnet").rpc, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: raw,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch {
    return Response.json({ jsonrpc: "2.0", error: { code: -32603, message: "mainnet RPC unavailable, try again" }, id: calls[0]?.id ?? null }, { status: 502 });
  }
}
