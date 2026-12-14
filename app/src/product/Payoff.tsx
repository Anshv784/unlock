import { useMemo, useState } from "react";
import type { GapMarket } from "../chain/markets";
import { pct, usd } from "../lib/format";
import { useWidth } from "./useWidth";

/**
 * What the money is worth on unlock day, for any price the share could end at.
 * Token alone: follows the share. Locked: flat, until the share climbs far enough to liquidate the short.
 */
export function Payoff({ m, amount, pre, listed, fee, net, liq, margin }: { m: GapMarket; amount: number; pre: number; listed: number; fee: number; net: number; liq: number; margin: number }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 250;
  const pad = { l: 56, r: 8, t: 26, b: 30 };
  const ok = pre > 0 && listed > 0 && amount > 0 && W > 0;
  const shares = ok ? (amount / pre) * (1 - fee) * m.ratio : 0;
  const alone = (p: number) => shares * p * (1 - fee);
  const locked = amount * (1 + net);
  const after = (p: number) => Math.max(0, alone(p) - margin);
  const p0 = listed * 0.2, p1 = Math.max(listed * 1.9, liq * 1.12);
  const top = Math.max(alone(p1), locked) * 1.08;
  const x = (p: number) => pad.l + ((p - p0) / (p1 - p0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / top) * (H - pad.t - pad.b);
  const ticks = useMemo(() => {
    const raw = top / 4, mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw) ?? raw;
    return Array.from({ length: 4 }, (_, i) => step * i).filter((v) => v < top);
  }, [top]);

  const p = hover != null ? Math.min(p1, Math.max(p0, p0 + ((hover - pad.l) / (W - pad.l - pad.r)) * (p1 - p0))) : listed * 0.7;
  const gone = p >= liq;
  return (
    <section className="payoff">
      <header>
        <h2>What {usd(amount, 0)} becomes on unlock day</h2>
        {ok && (
          <p>
            If {m.listedSymbol} ends at <b>{usd(p, 0)}</b> ({p >= listed ? "up" : "down"} {pct(Math.abs(p / listed - 1), 0)}): locked <b className={gone ? "neg" : "pos"}>{usd(gone ? after(p) : locked, 0)}</b>
            {gone ? ", liquidated on the way" : ""}, token alone <b>{usd(alone(p), 0)}</b>
          </p>
        )}
      </header>
      <div ref={box} style={{ height: H }} className="pay-plot" onPointerMove={(e) => setHover(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerLeave={() => setHover(null)}>
        {ok && (
          <svg width={W} height={H} role="img" aria-label={`Locked stays at ${usd(locked, 0)} unless ${m.listedSymbol} passes ${usd(liq, 0)}`}>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="pc-grid" />
                <text x={pad.l - 10} y={y(v) + 4} className="pc-axis" textAnchor="end">
                  {usd(v, 0)}
                </text>
              </g>
            ))}
            <rect x={x(liq)} y={pad.t} width={Math.max(0, W - pad.r - x(liq))} height={H - pad.t - pad.b} className="pay-danger" />
            {[0.4, 1, 1.6].map((k) => (
              <text key={k} x={x(listed * k)} y={H - 9} className="pc-axis" textAnchor="middle">
                {k === 1 ? `${usd(listed, 0)} today` : usd(listed * k, 0)}
              </text>
            ))}
            <line x1={x(listed)} x2={x(listed)} y1={pad.t} y2={H - pad.b} className="pc-cross" />
            <path d={`M${x(p0)},${y(alone(p0))}L${x(p1)},${y(alone(p1))}`} className="pay-alone" />
            <path d={`M${x(p0)},${y(locked)}L${x(liq)},${y(locked)}`} className="pay-locked" />
            <path d={`M${x(liq)},${y(after(liq))}L${x(p1)},${y(after(p1))}`} className="pay-after" />
            <text x={x(p0) + 8} y={y(locked) - 10} className="pay-l pos">
              Locked
            </text>
            <text x={x(listed * 1.42)} y={y(alone(listed * 1.42)) - 14} className="pay-l" textAnchor="end">
              Token alone
            </text>
            <text x={Math.min(x(liq) + 8, W - 112)} y={pad.t - 9} className="pay-l neg">
              Liquidated {usd(liq, 0)}
            </text>
            <line x1={x(p)} x2={x(p)} y1={pad.t} y2={H - pad.b} className="pc-cross strong" />
            <circle cx={x(p)} cy={y(alone(p))} r="4.5" fill="#8fe0dc" />
            <circle cx={x(p)} cy={y(gone ? after(p) : locked)} r="4.5" fill={gone ? "#ff8a80" : "#6fe0a6"} />
          </svg>
        )}
      </div>
    </section>
  );
}
