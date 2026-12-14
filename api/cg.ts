// CoinGecko Pro proxy: keeps the API key on the server and caches at the edge.
// GET /api/cg?p=/coins/anthropic-prestocks-2/market_chart&vs_currency=usd&days=200
// Only the read endpoints Unlock uses are allowed.
const ALLOW = [
  /^\/rwas\/list$/,
  /^\/rwas\/[\w-]+(\/tickers|\/market_chart)?$/,
  /^\/coins\/[\w-]+(\/market_chart(\/range)?|\/ohlc)?$/,
  /^\/simple\/price$/,
  /^\/derivatives(\/exchanges\/[\w-]+)?$/,
  /^\/onchain\/networks\/solana\/tokens\/\w+(\/pools|\/info|\/holders_chart|\/top_holders|\/trades)?$/,
  /^\/onchain\/networks\/solana\/pools\/\w+(\/trades|\/ohlcv\/\w+)?$/,
  /^\/onchain\/simple\/networks\/solana\/token_price\/[\w,]+$/,
  /^\/onchain\/wallets\/\w+\/balances$/,
  /^\/onchain\/networks\/solana\/wallets\/\w+\/(trades|transfers)$/,
  /^\/global\/fear_and_greed_chart$/,
];
const TTL: [RegExp, number][] = [
  [/trades/, 10],
  [/market_chart|holders_chart|ohlc/, 300],
  [/wallets/, 20],
  [/derivatives/, 60],
];

export default async function handler(req: any, res: any) {
  const url = new URL(req.url, "http://x");
  const p = url.searchParams.get("p") ?? "";
  if (!ALLOW.some((r) => r.test(p))) return res.status(400).json({ error: "endpoint not allowed" });
  url.searchParams.delete("p");
  const key = process.env.COINGECKO_API_KEY ?? (globalThis as any).__DEV_ENV?.COINGECKO_API_KEY;
  if (!key) return res.status(500).json({ error: "COINGECKO_API_KEY is not set" });
  const qs = url.searchParams.toString();
  const r = await fetch(`https://pro-api.coingecko.com/api/v3${p}${qs ? "?" + qs : ""}`, { headers: { "x-cg-pro-api-key": key, accept: "application/json" } });
  const body = await r.text();
  const ttl = TTL.find(([re]) => re.test(p))?.[1] ?? 30;
  res.setHeader("content-type", "application/json");
  if (r.ok) res.setHeader("cache-control", `public, s-maxage=${ttl}, stale-while-revalidate=${ttl * 4}`);
  res.statusCode = r.status;
  res.end(body);
}
