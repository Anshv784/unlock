import { useEffect, useState } from "react";
import type { GapMarket } from "../chain/markets";
import type { MarketData } from "../lib/useMarket";
import type { Stream } from "../lib/stream";
import { calls, latestTrades, type Trade } from "../lib/cg";
import { CG_LOGO } from "../ui/CG";
import { num, pct, signed, txLink, usd, usdShort } from "../lib/format";

const ago = (ms: number) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86_400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86_400)}d ago`;
};
const dex = (s: string) => s.replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function useSecond(ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export function Trades({ m, multiplier }: { m: GapMarket; multiplier: number }) {
  const [rows, setRows] = useState<Trade[] | null>(null);
  const [err, setErr] = useState(false);
  useSecond();
  useEffect(() => {
    let dead = false;
    setRows(null);
    const load = () =>
      latestTrades(m, multiplier)
        .then((r) => !dead && (setRows(r.filter((x) => x.usd >= 1).slice(0, 14)), setErr(false)))
        .catch(() => !dead && setErr(true));
    load();
    const t = setInterval(() => !document.hidden && load(), 10_000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, [m.key, multiplier]);
  const max = Math.max(1, ...(rows ?? []).map((r) => r.usd));
  return (
    <>
      <table className="tb trades">
        <thead>
          <tr>
            <th>When</th>
            <th>Side</th>
            <th className="r">Size</th>
            <th className="r">Price</th>
            <th className="opt">Where</th>
            <th className="r">
              <span className="sr">Transaction</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows?.map((r) => (
            <tr key={r.id}>
              <td>{ago(r.at)}</td>
              <td className={r.buy ? "pos" : "neg"}>{r.buy ? "Buy" : "Sell"}</td>
              <td className="r mono">
                <i className="bar-in" style={{ width: `${Math.sqrt(r.usd / max) * 100}%` }} data-buy={r.buy || undefined} />
                {usd(r.usd)}
              </td>
              <td className="r mono">{r.tokens ? usd(r.usd / r.tokens) : ""}</td>
              <td className="opt">{dex(r.dex)}</td>
              <td className="r">
                <a href={txLink(r.tx).replace(/\?.*/, "")} target="_blank" rel="noreferrer">
                  View
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows && <p className="note">{err ? "CoinGecko didn't answer. Trying again." : "Loading trades…"}</p>}
      {rows?.length === 0 && <p className="note">No trades over $1 lately.</p>}
    </>
  );
}

export function Venues({ m, d, s }: { m: GapMarket; d: MarketData; s: Stream }) {
  return (
    <>
      <table className="tb">
        <thead>
          <tr>
            <th>Short {m.listedSymbol} on</th>
            <th className="r">Price</th>
            <th className="r">Funding</th>
            <th className="r">Open interest</th>
            <th className="r opt">24h volume</th>
          </tr>
        </thead>
        <tbody>
          {d.perps.slice(0, 8).map((p) => {
            const mine = p.venue === "Phoenix", px = mine && s.mark ? s.mark : p.price;
            return (
              <tr key={p.venue + p.symbol} data-mine={mine || undefined}>
                <td>
                  <b>{p.venue}</b> {mine && <em>Unlock uses this</em>}
                </td>
                <td className="r mono">{usd(px)}</td>
                <td className={`r mono ${p.funding > 0 ? "pos" : p.funding < 0 ? "neg" : ""}`}>{p.funding.toFixed(4)}%</td>
                <td className="r mono">{mine && s.oi ? usdShort(s.oi) : p.oi ? usdShort(p.oi) : "n/a"}</td>
                <td className="r mono opt">{mine && s.volume ? usdShort(s.volume) : p.volume ? usdShort(p.volume) : "n/a"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {d.perps.length === 0 && <p className="note">Loading venues…</p>}
      <p className="note">Positive funding pays the short. Unlock uses Phoenix because its short fits in the same Solana transaction as the buy.</p>
    </>
  );
}

export function Pools({ d }: { d: MarketData }) {
  const total = d.pools.reduce((a: number, p: any) => a + p.reserve, 0);
  const h = d.history, gaps = h.map((r) => r.gap);
  // one row an exchange: its busiest pair's price, all its pairs' volume
  const venues = [...d.venues.reduce((a, v) => a.set(v.name, a.has(v.name) ? { ...a.get(v.name)!, volume: a.get(v.name)!.volume + v.volume } : v), new Map<string, (typeof d.venues)[number]>()).values()].filter((v) => v.volume > 1);
  const s0 = h.find((r) => r.supply > 0)?.supply ?? 0, s1 = h.at(-1)?.supply ?? 0;
  return (
    <>
      <dl className="facts">
        <div>
          <dt>Pool depth</dt>
          <dd>{total ? usdShort(total) : "…"}</dd>
        </div>
        <div>
          <dt>24h volume</dt>
          <dd>{d.live?.preVol ? usdShort(d.live.preVol) : "…"}</dd>
        </div>
        <div>
          <dt>Wallets, mostly dust</dt>
          <dd>{d.info?.holders ? d.info.holders.toLocaleString("en-US") : "…"}</dd>
        </div>
        <div>
          <dt>Gap range so far</dt>
          <dd>{gaps.length ? `${pct(Math.min(...gaps), 0)} to ${pct(Math.max(...gaps), 0)}` : "…"}</dd>
        </div>
        <div>
          <dt>Token supply since listing</dt>
          <dd>{s0 && s1 ? signed(s1 / s0 - 1, 0) : "…"}</dd>
        </div>
      </dl>
      <table className="tb">
        <thead>
          <tr>
            <th>Pool</th>
            <th className="opt">Where</th>
            <th className="r">Depth</th>
            <th className="r">24h volume</th>
            <th className="r opt">Trades</th>
          </tr>
        </thead>
        <tbody>
          {d.pools.slice(0, 7).map((p: any) => (
            <tr key={p.address}>
              <td>
                <a href={`https://www.geckoterminal.com/solana/pools/${p.address}`} target="_blank" rel="noreferrer">
                  {p.name}
                </a>
              </td>
              <td className="opt">{dex(p.dex)}</td>
              <td className="r mono">
                <i className="bar-in" data-buy style={{ width: `${total ? (p.reserve / total) * 100 : 0}%` }} />
                {usdShort(p.reserve)}
              </td>
              <td className="r mono">{usdShort(p.volume)}</td>
              <td className="r mono opt">{num(p.txs, 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {venues.length > 0 && (
        <table className="tb">
          <thead>
            <tr>
              <th>Price by exchange</th>
              <th className="r">Price</th>
              <th className="r">24h volume</th>
              <th className="r opt">Spread</th>
            </tr>
          </thead>
          <tbody>
            {venues.map((v) => (
              <tr key={v.name}>
                <td>{v.name}</td>
                <td className="r mono">{usd(v.price)}</td>
                <td className="r mono">{usdShort(v.volume)}</td>
                <td className="r mono opt">{v.spread ? `${v.spread.toFixed(2)}%` : "n/a"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="note">Big locks move these pools. The review step shows the real price for your size.</p>
    </>
  );
}

export function Sources() {
  useSecond();
  const list = [...calls.entries()].sort((a, b) => b[1] - a[1]);
  return (
    <>
      <table className="tb">
        <thead>
          <tr>
            <th>
              <img src={CG_LOGO} alt="" className="cg-i" /> CoinGecko endpoint
            </th>
            <th className="r">Last used</th>
          </tr>
        </thead>
        <tbody>
          {list.map(([p, t]) => (
            <tr key={p}>
              <td className="mono">{p}</td>
              <td className="r">{ago(t)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">The live share price streams from Phoenix. The live token price is Jupiter's, read every 2.5 seconds and ignored when it strays more than 1.5% from CoinGecko.</p>
    </>
  );
}
