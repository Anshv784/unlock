// Live prices. The share's mark comes from Phoenix's websocket as it changes (many times a second); the token's
// price comes from Jupiter, which moves with every swap. CoinGecko supplies the history and keeps Jupiter honest: one odd
// swap in a thin pool can throw Jupiter's last price 10% off for half a minute, so a jump counts only once CoinGecko agrees.
import { useEffect, useRef, useState } from "react";
import type { GapMarket } from "../chain/markets";

const WS = "wss://perp-api.phoenix.trade/v1/ws";
const JUP_PRICE = "https://lite-api.jup.ag/price/v3";

export type Tick = { t: number; pre: number; listed: number };
export type Stream = {
  mark: number;
  token: number;
  funding: number; // yearly, what the short earns (+) or pays (-) at the current rate
  oi: number;
  volume: number;
  dayChange: number;
  up: boolean;
  ticks: Tick[]; // one a second, for the chart
};
const MAX_DRIFT = 0.015;
const none: Stream = { mark: 0, token: 0, funding: 0, oi: 0, volume: 0, dayChange: 0, up: false, ticks: [] };

/** @param check CoinGecko's current token price, 0 until it loads */
export function useStream(m: GapMarket, check: number): Stream {
  const ref = useRef(check);
  ref.current = check;
  const [s, setS] = useState(none);
  const now = useRef<Stream>({ ...none });
  useEffect(() => {
    const cur: Stream = (now.current = { ...none, ticks: [] });
    setS(cur);
    const born = Date.now();
    let dead = false, ws: WebSocket | null = null, wait = 1000, heard = 0, dirty = false, retry: any;

    const open = () => {
      if (dead) return;
      ws = new WebSocket(WS);
      ws.onopen = () => {
        wait = 1000;
        heard = Date.now();
        for (const channel of ["markPrice", "marketStats"]) ws!.send(JSON.stringify({ type: "subscribe", subscription: { channel, symbol: m.phoenixSymbol } }));
      };
      ws.onmessage = (e) => {
        if (typeof e.data !== "string") return;
        let d: any;
        try {
          d = JSON.parse(e.data);
        } catch {
          return;
        }
        if (d.symbol !== m.phoenixSymbol) return;
        heard = Date.now();
        if (d.channel === "markPrice" && d.markPrice > 0) cur.mark = Number(d.markPrice);
        if (d.channel === "marketStats") {
          cur.mark ||= Number(d.markPrice);
          cur.funding = Number(d.annualizedFundingRate ?? 0) / 100;
          cur.oi = Number(d.openInterest ?? 0) * Number(d.markPrice ?? 0);
          cur.volume = Number(d.dayVolumeUsd ?? 0);
          cur.dayChange = d.prevDayMarkPrice ? d.markPrice / d.prevDayMarkPrice - 1 : 0;
        }
        cur.up = true;
        dirty = true;
      };
      ws.onclose = () => {
        cur.up = false;
        dirty = true;
        retry = setTimeout(open, wait);
        wait = Math.min(wait * 2, 15_000);
      };
    };
    open();

    const price = () =>
      fetch(`${JUP_PRICE}?ids=${m.preMint}`)
        .then((r) => r.json())
        .then((r) => {
          const p = Number(r?.[m.preMint]?.usdPrice ?? 0);
          const cg = ref.current;
          if (!(p > 0) || (!cg && Date.now() - born < 8000)) return;
          cur.token = cg && Math.abs(p / cg - 1) > MAX_DRIFT ? cg : p;
          dirty = true;
        })
        .catch(() => {});
    price();
    const a = setInterval(() => !document.hidden && price(), 2500);
    // paint at most five times a second however fast the feed runs
    const b = setInterval(() => {
      if (!dirty || dead) return;
      dirty = false;
      setS({ ...cur });
    }, 200);
    const c = setInterval(() => {
      if (heard && Date.now() - heard > 12_000) ws?.close(); // a silent socket is a dead one
      if (cur.mark && cur.token) cur.ticks = [...cur.ticks.slice(-1800), { t: Date.now(), pre: cur.token, listed: cur.mark }];
      dirty = true;
    }, 1000);
    return () => {
      dead = true;
      clearInterval(a);
      clearInterval(b);
      clearInterval(c);
      clearTimeout(retry);
      if (ws) (ws.onclose = null), ws.close();
    };
  }, [m.key]);
  return s;
}
