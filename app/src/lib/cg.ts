// Everything Unlock knows about a gap comes from CoinGecko, through the /api/cg proxy (key stays server-side).
import type { GapMarket } from "../chain/markets";

const cache = new Map<string, { at: number; p: Promise<any> }>();
export function cg<T = any>(path: string, params: Record<string, string | number | boolean> = {}, ttlMs = 30_000): Promise<T> {
  const qs = new URLSearchParams({ p: path, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
  const key = qs.toString();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.p;
  const p = fetch(`/api/cg?${key}`).then(async (r) => {
    if (!r.ok) throw new Error(`CoinGecko ${path}: ${r.status}`);
    return r.json();
  });
  cache.set(key, { at: Date.now(), p });
  p.catch(() => cache.delete(key));
  return p;
}

/** A log of every CoinGecko endpoint the page has called, for the "Powered by CoinGecko" panel. */
export const calls = new Map<string, number>();
const tracked = <T,>(label: string, p: Promise<T>) => (calls.set(label, Date.now()), p);

export type Point = { t: number; v: number };
const day = (ms: number) => Math.floor(ms / 86_400_000) * 86_400_000;

/** Daily prices of the pre-IPO token and the listed share, aligned by day. */
export async function gapHistory(m: GapMarket) {
  const [pre, listed] = await Promise.all([
    tracked("/coins/{id}/market_chart", cg(`/coins/${m.cgPre}/market_chart`, { vs_currency: "usd", days: 365, interval: "daily" }, 600_000)),
    tracked("/coins/{id}/market_chart", cg(`/coins/${m.cgListed}/market_chart`, { vs_currency: "usd", days: 365, interval: "daily" }, 600_000)),
  ]);
  const L = new Map<number, number>((listed.prices as [number, number][]).map(([t, v]) => [day(t), v]));
  const rows: { t: number; pre: number; listed: number; gap: number; supply: number }[] = [];
  const caps = new Map<number, number>((pre.market_caps as [number, number][]).map(([t, v]) => [day(t), v]));
  for (const [t, v] of pre.prices as [number, number][]) {
    const l = L.get(day(t));
    if (!l || !v) continue;
    const cap = caps.get(day(t)) ?? 0;
    rows.push({ t: day(t), pre: v, listed: l, gap: 1 - v / (l * m.ratio), supply: cap / v });
  }
  // keep the last row per day
  const out = new Map<number, (typeof rows)[number]>();
  for (const r of rows) out.set(r.t, r);
  return [...out.values()].sort((a, b) => a.t - b.t);
}

/** The same two prices inside the last day (5-minute points) or month (hourly), lined up in time. */
export async function gapIntraday(m: GapMarket, days: 1 | 30) {
  const get = (id: string) => tracked("/coins/{id}/market_chart", cg(`/coins/${id}/market_chart`, { vs_currency: "usd", days }, days === 1 ? 120_000 : 600_000));
  const [pre, listed] = await Promise.all([get(m.cgPre), get(m.cgListed)]);
  const L = listed.prices as [number, number][];
  const rows: { t: number; pre: number; listed: number; gap: number }[] = [];
  let j = 0;
  for (const [t, v] of pre.prices as [number, number][]) {
    while (j + 1 < L.length && L[j + 1][0] <= t) j++;
    if (!L.length || L[j][0] > t + 600_000 || !v) continue;
    const l = L[j][1];
    rows.push({ t, pre: v, listed: l * m.ratio, gap: 1 - v / (l * m.ratio) });
  }
  return rows;
}

export type Trade = { id: string; at: number; buy: boolean; usd: number; tokens: number; dex: string; tx: string };
/** Latest swaps of the pre-IPO token across its Solana pools. */
export async function latestTrades(m: GapMarket, multiplier: number): Promise<Trade[]> {
  const r = await tracked("/onchain/…/tokens/{t}/trades", cg(`/onchain/networks/solana/tokens/${m.preMint}/trades`, {}, 8_000));
  return (r.data ?? []).map((x: any) => {
    const a = x.attributes, buy = a.to_token_address === m.preMint;
    return { id: x.id, at: Date.parse(a.block_timestamp), buy, usd: Number(a.volume_in_usd ?? 0), tokens: Number(buy ? a.to_token_amount : a.from_token_amount) * multiplier, dex: String(a.pool_dex ?? ""), tx: a.tx_hash };
  });
}

/** Live prices of both tokens. /simple/price is per UI token; the onchain token_price endpoint is per raw unit
 *  for scaled-UI mints (Anthropic ×10, SpaceX ×5), so it is only used for the DEX volume. */
export async function livePrices(m: GapMarket) {
  const [r, oc] = await Promise.all([
    tracked("/simple/price", cg("/simple/price", { ids: `${m.cgPre},${m.cgListed}`, vs_currencies: "usd", include_24hr_change: true, include_last_updated_at: true }, 15_000)),
    tracked("/onchain/simple/…/token_price", cg(`/onchain/simple/networks/solana/token_price/${m.preMint}`, { include_24hr_vol: true }, 30_000)).catch(() => null),
  ]);
  return {
    pre: Number(r[m.cgPre]?.usd ?? 0),
    listed: Number(r[m.cgListed]?.usd ?? 0),
    preChange: Number(r[m.cgPre]?.usd_24h_change ?? 0) / 100,
    listedChange: Number(r[m.cgListed]?.usd_24h_change ?? 0) / 100,
    preVol: Number(oc?.data?.attributes?.h24_volume_usd?.[m.preMint] ?? 0),
    at: Number(r[m.cgPre]?.last_updated_at ?? 0),
  };
}

export type Venue = { name: string; logo?: string; pair: string; price: number; volume: number; spread: number; url?: string };

/** Where the pre-IPO asset trades, from CoinGecko's RWA tickers. */
export async function preVenues(m: GapMarket): Promise<Venue[]> {
  const r = await tracked("/rwas/{id}/tickers", cg(`/rwas/${m.rwaPre}/tickers`, {}, 120_000));
  return (r.tickers ?? [])
    .filter((t: any) => String(t.base).toUpperCase() === m.preMint.toUpperCase())
    .map((t: any) => ({
      name: t.market?.name ?? "?",
      logo: t.market?.logo,
      pair: t.target?.length > 20 ? (t.target.toUpperCase().startsWith("EPJF") ? "USDC" : t.target.toUpperCase().startsWith("SO111") ? "SOL" : t.target.slice(0, 4) + "…") : t.target,
      price: Number(t.converted_last?.usd ?? 0),
      volume: Number(t.converted_volume?.usd ?? 0),
      spread: Number(t.bid_ask_spread_percentage ?? 0),
      url: t.trade_url,
    }))
    .sort((a: Venue, b: Venue) => b.volume - a.volume);
}

/** Pools of the pre-IPO token on Solana with their reserves. */
export async function prePools(m: GapMarket) {
  const r = await tracked("/onchain/…/tokens/{t}/pools", cg(`/onchain/networks/solana/tokens/${m.preMint}/pools`, {}, 120_000));
  return (r.data ?? []).map((p: any) => ({
    address: p.attributes.address,
    name: p.attributes.name,
    dex: p.relationships?.dex?.data?.id ?? "",
    reserve: Number(p.attributes.reserve_in_usd ?? 0),
    volume: Number(p.attributes.volume_usd?.h24 ?? 0),
    txs: (p.attributes.transactions?.h24?.buys ?? 0) + (p.attributes.transactions?.h24?.sells ?? 0),
  }));
}

/** Token info: holders and how concentrated they are. */
export async function preInfo(m: GapMarket) {
  const r = await tracked("/onchain/…/tokens/{t}/info", cg(`/onchain/networks/solana/tokens/${m.preMint}/info`, {}, 600_000));
  const a = r.data.attributes;
  return { holders: Number(a.holders?.count ?? 0), distribution: a.holders?.distribution_percentage ?? null, image: a.image_url as string | undefined };
}

export type Perp = { venue: string; symbol: string; price: number; funding: number; oi: number; volume: number; solana: boolean };
const SOLANA_PERPS = ["phoenix", "backpack-futures", "pacifica", "bulk", "gmx-perpetuals-v2-solana"];

/** Every perp on the listed stock that CoinGecko tracks, across venues. */
export async function perps(m: GapMarket): Promise<Perp[]> {
  const sym = m.phoenixSymbol.toUpperCase();
  const match = (s: string) => {
    const u = s.toUpperCase();
    return u === sym || u.startsWith(sym + "-") || u.startsWith(sym + "/") || u.startsWith(sym + "USD") || u.startsWith(sym + ".") || u.startsWith("XYZ:" + sym + "-") || u === "SPACEX-USD" && sym === "SPCX";
  };
  const [all, ...ex] = await Promise.all([
    tracked("/derivatives", cg("/derivatives", {}, 60_000)).catch(() => []),
    ...SOLANA_PERPS.map((id) => tracked("/derivatives/exchanges/{id}", cg(`/derivatives/exchanges/${id}`, { include_tickers: "unexpired" }, 60_000)).catch(() => null)),
  ]);
  const out: Perp[] = [];
  for (const t of all as any[]) if (match(t.symbol) || t.index_id === sym) out.push({ venue: t.market.replace(" (Futures)", ""), symbol: t.symbol, price: Number(t.price), funding: Number(t.funding_rate), oi: Number(t.open_interest ?? 0), volume: Number(t.volume_24h ?? 0), solana: false });
  ex.forEach((e: any, i) => {
    for (const t of e?.tickers ?? [])
      if (match(t.symbol))
        out.push({ venue: e.name.replace(" (Futures)", "").replace(" Perpetuals V2 (Solana)", " (Solana)"), symbol: t.symbol, price: Number(t.last), funding: Number(t.funding_rate ?? 0), oi: Number(t.open_interest_usd ?? 0), volume: Number(t.converted_volume?.usd ?? t.h24_volume ?? 0), solana: true, ...(SOLANA_PERPS[i] === "phoenix" ? { venue: "Phoenix" } : {}) });
  });
  const seen = new Set<string>();
  return out.filter((p) => (seen.has(p.venue + p.symbol) ? false : (seen.add(p.venue + p.symbol), true))).sort((a, b) => Number(b.venue === "Phoenix") - Number(a.venue === "Phoenix") || b.oi - a.oi);
}

/** A wallet's holdings as CoinGecko reports them (amounts are raw units for scaled-UI tokens). */
export async function walletBalances(owner: string) {
  const r = await tracked("/onchain/wallets/{a}/balances", cg(`/onchain/wallets/${owner}/balances`, { networks: "solana" }, 20_000));
  return (r.data?.attributes?.balances ?? []) as { address: string; symbol: string; balance: string; balance_raw: string; price_usd: string; value_usd: string; decimals: number }[];
}
