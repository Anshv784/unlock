import { useEffect, useState } from "react";
import type { GapMarket } from "../chain/markets";
import { gapHistory, livePrices, perps, preInfo, prePools, preVenues, type Perp, type Venue } from "./cg";
import { PHOENIX_API } from "../chain/legs";

export type MarketData = {
  history: Awaited<ReturnType<typeof gapHistory>>;
  live: Awaited<ReturnType<typeof livePrices>> | null;
  venues: Venue[];
  pools: Awaited<ReturnType<typeof prePools>>;
  info: Awaited<ReturnType<typeof preInfo>> | null;
  perps: Perp[];
  phoenix: { mark: number; fundingApr: number; oi: number } | null;
  feeBps: number;
  multiplier: number;
  error?: string;
};

const empty: MarketData = { history: [], live: null, venues: [], pools: [], info: null, perps: [], phoenix: null, feeBps: 100, multiplier: 1 };

async function phoenixStats(sym: string) {
  const [mark, fund] = await Promise.all([
    fetch(`${PHOENIX_API}/v1/market/${sym}/mark-price`).then((r) => r.json()),
    fetch(`${PHOENIX_API}/v1/funding/overview/${sym}`).then((r) => r.json()),
  ]);
  // average hourly funding over the last 7 days (all the API returns), per unit, as a yearly rate the short receives
  const pts = (fund.points ?? []).slice(-24 * 7) as { fundingAmountPerUnit: string; markPrice: string }[];
  const hourly = pts.length ? pts.reduce((s, p) => s + Number(p.fundingAmountPerUnit) / Number(p.markPrice), 0) / pts.length : 0;
  return { mark: Number(mark.markPrice?.price ?? 0), fundingApr: hourly * 24 * 365, oi: 0 };
}

export function useMarket(m: GapMarket, mintRules?: { feeBps: number; multiplier: number }) {
  const [d, setD] = useState<MarketData>(empty);
  useEffect(() => {
    let dead = false;
    setD(empty);
    const set = (p: Partial<MarketData>) => !dead && setD((x) => ({ ...x, ...p }));
    gapHistory(m).then((history) => set({ history })).catch((e) => set({ error: e.message }));
    preVenues(m).then((venues) => set({ venues })).catch(() => {});
    prePools(m).then((pools) => set({ pools })).catch(() => {});
    preInfo(m).then((info) => set({ info })).catch(() => {});
    perps(m).then((p) => set({ perps: p })).catch(() => {});
    const tick = () => {
      livePrices(m).then((live) => set({ live })).catch(() => {});
      phoenixStats(m.phoenixSymbol).then((phoenix) => set({ phoenix })).catch(() => {});
    };
    tick();
    const t = setInterval(tick, 15_000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, [m.key]);
  useEffect(() => {
    if (mintRules) setD((x) => ({ ...x, ...mintRules }));
  }, [mintRules?.feeBps, mintRules?.multiplier]);
  return d;
}
