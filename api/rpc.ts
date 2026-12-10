// Solana JSON-RPC proxy, so the RPC key stays on the server. Read and send methods only.
const METHODS = new Set([
  "getAccountInfo", "getMultipleAccounts", "getBalance", "getTokenAccountBalance", "getTokenAccountsByOwner", "getProgramAccounts",
  "getLatestBlockhash", "getSlot", "getEpochInfo", "getSignatureStatuses", "getTransaction", "getSignaturesForAddress",
  "simulateTransaction", "sendTransaction", "getAddressLookupTable", "getMinimumBalanceForRentExemption", "getFeeForMessage", "isBlockhashValid", "getBlockHeight",
]);

const FORK_METHODS = new Set(["surfnet_resetAccount", "surfnet_setAccount", "surfnet_timeTravel"]);

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  const calls = Array.isArray(body) ? body : [body];
  // Fork mode (local demo only): talk to a Surfpool mainnet fork and allow its sync cheatcodes.
  // (in dev, Vite's process polyfill hides the real env, so the dev server passes it as __DEV_ENV)
  const fork = ((globalThis as any).__DEV_ENV?.FORK ?? process.env.FORK) === "1";
  const ok = (m: string) => METHODS.has(m) || (fork && FORK_METHODS.has(m));
  if (!calls.length || calls.length > 20 || !calls.every((c: any) => ok(c?.method))) return res.status(400).json({ error: "method not allowed" });
  const toMainnet = String(req.url ?? "").includes("mainnet=1");
  const rpc = fork && !toMainnet ? "http://127.0.0.1:8899" : process.env.SOLANA_RPC ?? (globalThis as any).__DEV_ENV?.SOLANA_RPC ?? "https://api.mainnet-beta.solana.com";
  const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  res.setHeader("content-type", "application/json");
  res.statusCode = r.status;
  res.end(await r.text());
}
