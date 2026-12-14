import { useEffect, useMemo, useState } from "react";
import type { GapMarket } from "../chain/markets";
import type { MarketData } from "../lib/useMarket";
import type { Stream } from "../lib/stream";
import { gapIntraday } from "../lib/cg";
import { CG_LOGO } from "../ui/CG";
import { pct, usd } from "../lib/format";
import { useWidth } from "./useWidth";

type Row = { t: number; pre: number; listed: number };
const SPANS = ["Live", "1D", "1W", "1M", "All"] as const;
type Span = (typeof SPANS)[number];
const DAY = 86_400_000;

/** The share is the rim, the token is the water. What's left dry between them is the gap. */
export function PriceChart({ m, d, s, pre, listed }: { m: GapMarket; d: MarketData; s: Stream; pre: number; listed: number }) {
  const [span, setSpan] = useState<Span>("1D");
  const [mode, setMode] = useState<"price" | "gap">("price");
  const [fine, setFine] = useState<Row[]>([]);
  const [hourly, setHourly] = useState<Row[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useWidth<HTMLDivElement>();

  useEffect(() => {
    let dead = false;
    setFine([]);
    setHourly([]);
    const day = () => gapIntraday(m, 1).then((r) => !dead && setFine(r)).catch(() => {});
    day();
    gapIntraday(m, 30).then((r) => !dead && setHourly(r)).catch(() => {});
    const t = setInterval(day, 180_000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, [m.key]);

  const sec = Math.floor(Date.now() / 1000);
  const rows = useMemo<Row[]>(() => {
    const now: Row[] = pre && listed ? [{ t: Date.now(), pre, listed: listed * m.ratio }] : [];
    const ticks = s.ticks.map((x) => ({ ...x, listed: x.listed * m.ratio }));
    const since = (r: Row[], ms: number) => r.filter((x) => x.t > Date.now() - ms);
    const join = (r: Row[], more: Row[]) => [...r.filter((x) => !more.length || x.t < more[0].t), ...more];
    if (span === "Live") return join(since(fine, 3_600_000), ticks).concat(now);
    if (span === "1D") return join(since(fine, DAY), ticks.filter((_, i) => i % 20 === 0)).concat(now);
    if (span === "1W") return since(hourly, 7 * DAY).concat(now);
    if (span === "1M") return since(hourly, 30 * DAY).concat(now);
    return d.history.map((r) => ({ t: r.t, pre: r.pre, listed: r.listed * m.ratio })).concat(now);
  }, [span, fine, hourly, d.history, pre, listed, sec, m.key]);

  const H = W < 600 ? 300 : 400;
  const pad = { l: 0, r: W < 600 ? 62 : 78, t: 18, b: 28 };
  const g = useMemo(() => {
    if (rows.length < 2 || !W) return null;
    const t0 = rows[0].t, tl = rows[rows.length - 1].t;
    const runway = span === "All" ? (tl - t0) * 0.16 : 0;
    const t1 = tl + runway;
    const gap = (r: Row) => 1 - r.pre / r.listed;
    let lo: number, hi: number;
    if (mode === "gap") {
      const v = rows.map(gap);
      lo = Math.min(...v);
      hi = Math.max(...v);
      const p = Math.max(0.004, (hi - lo) * 0.25);
      lo = Math.max(0, lo - p * 2);
      hi += p;
    } else {
      lo = Math.min(...rows.map((r) => r.pre));
      hi = Math.max(...rows.map((r) => r.listed));
      const sp = hi - lo;
      lo = Math.max(0, lo - sp * 0.5);
      hi += sp * 0.1;
    }
    const x = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (W - pad.l - pad.r);
    const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (H - pad.t - pad.b);
    const line = (f: (r: Row) => number) => rows.map((r, i) => `${i ? "L" : "M"}${x(r.t).toFixed(1)},${y(f(r)).toFixed(1)}`).join("");
    const step = [0.001, 0.0025, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 100].find((k) => (hi - lo) / k <= 5) ?? 100;
    const ticks: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v < hi; v += step) ticks.push(v);
    const n = W < 600 ? 3 : 6;
    const times = Array.from({ length: n }, (_, i) => t0 + ((i + 0.5) / n) * (tl - t0));
    return { x, y, gap, ticks, step, times, t0, tl, t1, a: line(mode === "gap" ? gap : (r) => r.pre), b: line((r) => r.listed), base: H - pad.b };
  }, [rows, W, H, mode, span]);

  const last = rows[rows.length - 1];
  const at = hover != null && g ? rows.reduce((b, r) => (Math.abs(g.x(r.t) - hover) < Math.abs(g.x(b.t) - hover) ? r : b), rows[0]) : null;
  const when = (t: number, full = false) => {
    const o = new Date(t);
    const time = o.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", ...(span === "Live" && full ? { second: "2-digit" } : {}) });
    if (span === "Live" || (span === "1D" && !full)) return time;
    const day = o.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(span === "All" ? { timeZone: "UTC" } : {}) });
    return full && span !== "All" ? `${day}, ${time}` : day;
  };
  const gapNow = last ? 1 - last.pre / last.listed : 0;
  const readers = hover != null && at ? at : last;

  return (
    <div className="pc">
      <div className="pc-bar">
        <div className="seg" role="group" aria-label="Period">
          {SPANS.map((x) => (
            <button key={x} aria-pressed={span === x} onClick={() => setSpan(x)}>
              {x}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="Show">
          <button aria-pressed={mode === "price"} onClick={() => setMode("price")}>
            Prices
          </button>
          <button aria-pressed={mode === "gap"} onClick={() => setMode("gap")}>
            Gap
          </button>
        </div>
        {readers && (
          <div className="pc-read" aria-live="off">
            <span>{hover != null ? when(readers.t, true) : "Now"}</span>
            <span>
              {m.listedSymbol} <b>{usd(readers.listed)}</b>
            </span>
            <span>
              Token <b>{usd(readers.pre)}</b>
            </span>
            <span className="warm">
              Gap <b>{pct(1 - readers.pre / readers.listed)}</b>
            </span>
          </div>
        )}
      </div>
      <div
        className="pc-plot"
        ref={box}
        style={{ height: H }}
        onPointerMove={(e) => setHover(e.clientX - e.currentTarget.getBoundingClientRect().left)}
        onPointerLeave={() => setHover(null)}
      >
        {!g && <div className="pc-wait">Filling the chamber with CoinGecko history…</div>}
        {g && last && (
          <svg width={W} height={H} role="img" aria-label={`${m.company}: share ${usd(last.listed)}, token ${usd(last.pre)}, gap ${pct(gapNow)}`}>
            <defs>
              <linearGradient id="pc-water" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#2b8a90" stopOpacity="0.85" />
                <stop offset="1" stopColor="#0d3a47" stopOpacity="0.25" />
              </linearGradient>
              <linearGradient id="pc-dry" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#8fe0dc" stopOpacity="0.02" />
                <stop offset="1" stopColor="#8fe0dc" stopOpacity="0.07" />
              </linearGradient>
              <linearGradient id="pc-warm" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#ff7a4d" stopOpacity="0.4" />
                <stop offset="1" stopColor="#ff7a4d" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {g.ticks.map((v) => (
              <g key={v}>
                <line x1={0} x2={W - pad.r} y1={g.y(v)} y2={g.y(v)} className="pc-grid" />
                {(mode === "gap" ? Math.abs(g.y(v) - g.y(gapNow)) > 16 : Math.abs(g.y(v) - g.y(last.pre)) > 18 && Math.abs(g.y(v) - g.y(last.listed)) > 18) && (
                  <text x={W - pad.r + 10} y={g.y(v) + 4} className="pc-axis">
                    {mode === "gap" ? pct(v, g.step < 0.01 ? 1 : 0) : `$${v.toFixed(g.step < 1 ? 2 : 0)}`}
                  </text>
                )}
              </g>
            ))}
            {g.times.map((t) => (
              <text key={t} x={g.x(t)} y={H - 8} className="pc-axis" textAnchor="middle">
                {when(t)}
              </text>
            ))}
            {mode === "price" ? (
              <>
                <path d={`${g.b}L${g.x(g.tl)},${g.base}L${g.x(g.t0)},${g.base}Z`} fill="url(#pc-dry)" />
                <path d={`${g.a}L${g.x(g.tl)},${g.base}L${g.x(g.t0)},${g.base}Z`} fill="#0b2430" />
                <path d={`${g.a}L${g.x(g.tl)},${g.base}L${g.x(g.t0)},${g.base}Z`} fill="url(#pc-water)" />
                <path d={g.b} className="pc-share" />
                <path d={g.a} className="pc-token" />
                {span === "All" && (
                  <>
                    <line x1={g.x(g.tl)} y1={g.y(last.pre)} x2={g.x(g.t1)} y2={g.y(last.listed)} className="pc-runway" />
                    <text x={g.x(g.t1)} y={g.y(last.listed) - 12} className="pc-axis" textAnchor="end">
                      {new Date(m.unlock * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" })}, if it converts
                    </text>
                  </>
                )}
                <g className="pc-head" transform={`translate(${g.x(g.tl)} ${g.y(last.listed)})`}>
                  <circle r="4" fill="#fdf5ea" />
                </g>
                <g className="pc-head" transform={`translate(${g.x(g.tl)} ${g.y(last.pre)})`}>
                  <circle r="9" className="pc-ping" />
                  <circle r="4" fill="#8fe0dc" />
                </g>
                <text x={W - pad.r + 10} y={g.y(last.listed) + 5} className="pc-tag">
                  {usd(last.listed)}
                </text>
                <text x={W - pad.r + 10} y={g.y(last.pre) + 5} className="pc-tag wet">
                  {usd(last.pre)}
                </text>
              </>
            ) : (
              <>
                <path d={`${g.a}L${g.x(g.tl)},${g.base}L${g.x(g.t0)},${g.base}Z`} fill="url(#pc-warm)" />
                <path d={g.a} className="pc-gap" />
                <circle cx={g.x(g.tl)} cy={g.y(gapNow)} r="4" fill="#ff8a60" />
                <text x={W - pad.r + 10} y={g.y(gapNow) + 5} className="pc-tag warm">
                  {pct(gapNow)}
                </text>
              </>
            )}
            {at && hover != null && hover < W - pad.r && (
              <g>
                <line x1={g.x(at.t)} x2={g.x(at.t)} y1={pad.t} y2={g.base} className="pc-cross" />
                {mode === "price" ? (
                  <>
                    <line x1={g.x(at.t)} x2={g.x(at.t)} y1={g.y(at.listed)} y2={g.y(at.pre)} className="pc-span" />
                    <circle cx={g.x(at.t)} cy={g.y(at.listed)} r="4" fill="#fdf5ea" />
                    <circle cx={g.x(at.t)} cy={g.y(at.pre)} r="4" fill="#8fe0dc" />
                  </>
                ) : (
                  <circle cx={g.x(at.t)} cy={g.y(g.gap(at))} r="4" fill="#ff8a60" />
                )}
              </g>
            )}
          </svg>
        )}
      </div>
      <p className="src-note">
        <img src={CG_LOGO} alt="" /> History from CoinGecko. The live edge is Phoenix's mark and Jupiter's price.
      </p>
    </div>
  );
}
