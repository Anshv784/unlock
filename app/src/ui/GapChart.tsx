import { useMemo, useRef, useState } from "react";
import { usd, pct } from "../lib/format";

type Row = { t: number; pre: number; listed: number; gap: number };

/** Two lines, the listed share and the pre-IPO token, with the gap between them filled. Hover reads a day. */
export function GapChart({ rows, height = 260, ratio = 1, unlock, marks = [], compact = false }: { rows: Row[]; height?: number; ratio?: number; unlock?: number; marks?: { t: number; label: string }[]; compact?: boolean }) {
  const W = 1000;
  const H = height;
  const pad = { l: compact ? 6 : 48, r: compact ? 6 : 14, t: 14, b: compact ? 6 : 26 };
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<SVGSVGElement>(null);

  const g = useMemo(() => {
    if (rows.length < 2) return null;
    const t0 = rows[0].t;
    const tl = rows[rows.length - 1].t;
    // leave a short runway after today toward unlock instead of months of empty space
    const t1 = unlock ? Math.max(tl, Math.min(unlock * 1000, tl + (tl - t0) * 0.28)) : tl;
    const vals = rows.flatMap((r) => [r.pre, r.listed * ratio]);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const span = hi - lo || 1;
    lo -= span * 0.08;
    hi += span * 0.08;
    const x = (t: number) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
    const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const line = (k: (r: Row) => number) => rows.map((r, i) => `${i ? "L" : "M"}${x(r.t).toFixed(1)},${y(k(r)).toFixed(1)}`).join("");
    const top = rows.map((r, i) => `${i ? "L" : "M"}${x(r.t).toFixed(1)},${y(r.listed * ratio).toFixed(1)}`).join("");
    const bottom = [...rows].reverse().map((r) => `L${x(r.t).toFixed(1)},${y(r.pre).toFixed(1)}`).join("");
    const ticks = Array.from({ length: 4 }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / 4);
    const months: number[] = [];
    const d = new Date(t0);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + 1);
    while (d.getTime() < t1) {
      months.push(d.getTime());
      d.setUTCMonth(d.getUTCMonth() + (t1 - t0 > 200 * 86_400_000 ? 2 : 1));
      if (t1 - t0 < 120 * 86_400_000) d.setUTCDate(d.getUTCDate());
    }
    return { x, y, past: unlock ? unlock * 1000 > t1 : false, pre: line((r) => r.pre), listed: line((r) => r.listed * ratio), area: top + bottom + "Z", ticks, months, t0, t1 };
  }, [rows, H, ratio, unlock, compact]);

  if (!g) return <div className="chart-empty" style={{ height }}>Loading CoinGecko history…</div>;
  const last = rows[rows.length - 1];
  const h = hover != null ? rows[hover] : null;

  const onMove = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    const tx = ((e.clientX - r.left) / r.width) * W;
    let best = 0, bd = Infinity;
    rows.forEach((row, i) => {
      const dd = Math.abs(g.x(row.t) - tx);
      if (dd < bd) (bd = dd), (best = i);
    });
    setHover(best);
  };

  return (
    <div className="gapchart">
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <defs>
          <linearGradient id="gapfill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#6cf0c2" stopOpacity="0.32" />
            <stop offset="1" stopColor="#b48cff" stopOpacity="0.08" />
          </linearGradient>
          <linearGradient id="preline" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#ff5f8a" />
            <stop offset="1" stopColor="#ff9a6b" />
          </linearGradient>
        </defs>
        {!compact &&
          g.ticks.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={W - pad.r} y1={g.y(v)} y2={g.y(v)} className="grid" />
              <text x={pad.l - 8} y={g.y(v) + 4} className="axis" textAnchor="end">
                ${v.toFixed(0)}
              </text>
            </g>
          ))}
        {!compact &&
          g.months.map((t) => (
            <text key={t} x={g.x(t)} y={H - 6} className="axis" textAnchor="middle">
              {new Date(t).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })}
            </text>
          ))}
        <path d={g.area} fill="url(#gapfill)" className="area" />
        <path d={g.listed} className="ln-listed" vectorEffect="non-scaling-stroke" />
        <path d={g.pre} className="ln-pre" stroke="url(#preline)" vectorEffect="non-scaling-stroke" />
        {unlock && (
          <g>
            {g.past ? (
              <>
                <line x1={g.x(last.t)} x2={W - pad.r} y1={g.y(last.pre)} y2={g.y(last.listed * ratio)} className="converge" vectorEffect="non-scaling-stroke" />
                {!compact && (
                  <text x={W - pad.r} y={g.y(last.listed * ratio) - 10} className="axis gold-t" textAnchor="end">
                    unlock {new Date(unlock * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} →
                  </text>
                )}
              </>
            ) : (
              <>
                <line x1={g.x(unlock * 1000)} x2={g.x(unlock * 1000)} y1={pad.t} y2={H - pad.b} className="unlock-line" vectorEffect="non-scaling-stroke" />
                <line x1={g.x(last.t)} x2={g.x(unlock * 1000)} y1={g.y(last.pre)} y2={g.y(last.listed * ratio)} className="converge" vectorEffect="non-scaling-stroke" />
              </>
            )}
          </g>
        )}
        {marks.map((m) => (
          <g key={m.t}>
            <line x1={g.x(m.t)} x2={g.x(m.t)} y1={pad.t} y2={H - pad.b} className="mark-line" vectorEffect="non-scaling-stroke" />
            {!compact && (
              <text x={g.x(m.t) + 6} y={H - pad.b - 8} className="axis">
                {m.label}
              </text>
            )}
          </g>
        ))}
        {h && (
          <g>
            <line x1={g.x(h.t)} x2={g.x(h.t)} y1={pad.t} y2={H - pad.b} className="hover-line" vectorEffect="non-scaling-stroke" />
            <circle cx={g.x(h.t)} cy={g.y(h.listed * ratio)} r="5" className="dot-listed" />
            <circle cx={g.x(h.t)} cy={g.y(h.pre)} r="5" className="dot-pre" />
          </g>
        )}
      </svg>
      {!compact && (
        <div className="chart-read mono">
          <span className="faint">{new Date((h ?? last).t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}</span>
          <span>
            <i className="sw sw-listed" /> listed {usd((h ?? last).listed * ratio)}
          </span>
          <span>
            <i className="sw sw-pre" /> pre-IPO {usd((h ?? last).pre)}
          </span>
          <span className="pos">gap {pct((h ?? last).gap)}</span>
        </div>
      )}
    </div>
  );
}
