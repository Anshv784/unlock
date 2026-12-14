import { useEffect, useRef, useState } from "react";
import { CG_LOGO } from "../ui/CG";
import { Wordmark } from "../ui/Logo";
import { link } from "../lib/router";
import { MARKETS } from "../chain/markets";
import { gapHistory } from "../lib/cg";
import { usd, pct } from "../lib/format";

export const fmt = (ts: number, year = true) => new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
type Market = (typeof MARKETS)[number];
export type Px = { pre: number; listed: number };

/** A lock chamber per market. The rim is one share; the water's surface is the token, day by day. */
function Tank({ m, px }: { m: Market; px?: Px }) {
  const [rows, setRows] = useState<{ t: number; gap: number }[]>([]);
  useEffect(() => {
    let dead = false;
    gapHistory(m)
      .then((x) => !dead && setRows(x.map((r) => ({ t: r.t > 1e12 ? r.t / 1000 : r.t, gap: r.gap }))))
      .catch(() => {});
    return () => {
      dead = true;
    };
  }, [m]);
  const gap = px ? 1 - px.pre / px.listed : rows.length ? rows[rows.length - 1].gap : 0.3;
  const pts = rows.length > 1 ? [...rows.slice(0, -1).map((r) => r.gap), gap] : [gap, gap];
  const line = pts.map((g, i) => `${i ? "L" : "M"}${((i / (pts.length - 1)) * 1000).toFixed(1)},${(Math.max(0, g) * 1000).toFixed(1)}`).join("");
  return (
    <a className="tank" href={`/app/${m.key}`} onClick={(e) => link(e, `/app/${m.key}`)}>
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
        <path d={`${line}L1000,1000L0,1000Z`} fill="url(#water)" />
        <path d={line} className="surface" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="tank-share">
        Share <b>{px ? usd(px.listed) : "…"}</b>
      </span>
      <span className="tank-gap" style={{ height: `${gap * 100}%` }}>
        <b>{px ? pct(gap) : "…"}</b>
      </span>
      <span className="tank-token" style={{ top: `${gap * 100}%` }}>
        Token <b>{px ? usd(px.pre) : "…"}</b>
      </span>
      <span className="tank-foot">
        <span>
          <strong>{m.company}</strong>
          Converts {fmt(m.unlock)}
        </span>
        <span className="tank-go">Open</span>
      </span>
      {rows.length > 1 && <span className="tank-since">{fmt(rows[0].t, false)} to today</span>}
    </a>
  );
}

export function Gaps({ live }: { live: Record<string, Px> }) {
  return (
    <section className="deep" id="gaps">
      <svg width="0" height="0" className="defs" aria-hidden>
        <linearGradient id="water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2b8a90" />
          <stop offset="0.5" stopColor="#14515d" />
          <stop offset="1" stopColor="#0a2e3a" />
        </linearGradient>
      </svg>
      <header className="deep-head">
        <h2>Two gaps open today.</h2>
        <p>
          <img src={CG_LOGO} alt="" /> The rim is one share. The water is what the token has cost each day, from CoinGecko.
        </p>
      </header>
      <div className="tanks">
        {MARKETS.map((m) => (
          <Tank key={m.key} m={m} px={live[m.key]} />
        ))}
      </div>
    </section>
  );
}

export function Proof() {
  return (
    <section className="deep split" id="numbers">
      <div>
        <h2>We ran one for $40.</h2>
        <p>One signature bought the token and opened the short, with four checks before the money moved and three after. It ran on a copy of Solana mainnet, using the real Jupiter route and the real Phoenix program.</p>
      </div>
      <div className="slip">
        <div className="slip-head">
          <b>Lock receipt</b>
          <span>Dec 11, 2026</span>
        </div>
        <dl>
          <div>
            <dt>Paid</dt>
            <dd>40.00 USDC</dd>
          </div>
          <div>
            <dt>Bought</dt>
            <dd>0.5075 ANTHROPIC</dd>
          </div>
          <div>
            <dt>Shorted</dt>
            <dd>0.50 ANT at $116.63</dd>
          </div>
        </dl>
        <div className="slip-total">
          <span>Gap locked</span>
          <b>32.41%</b>
        </div>
      </div>
    </section>
  );
}

export function Risks() {
  const items: [string, string][] = [
    ["Conversion", "It only pays if PreStocks delivers the shares. Their attestations say they are not audits."],
    ["Margin", "If the share climbs past your collateral, the short is liquidated and the lock is gone. You see that price before you open."],
    ["Issuer", "They can freeze the token or change its fee. Unlock checks the rules when you lock, not after."],
    ["Funding", "The short pays or earns a little every hour, so the final number moves."],
  ];
  return (
    <section className="deep split" id="risks">
      <h2>What can still go wrong.</h2>
      <dl className="risks">
        {items.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The name, standing in water as deep as today's price. */
function Sunk({ level }: { level: number }) {
  const text = useRef<SVGTextElement>(null);
  const [box, setBox] = useState({ x: 0, y: -240, w: 1010, h: 250 });
  useEffect(() => {
    let dead = false;
    const fit = () => {
      const b = text.current?.getBBox();
      // cap height of the face is about 0.7em; trim the box to the letters
      if (!dead && b?.width) setBox({ x: b.x + 10, y: -232, w: b.width - 18, h: 240 });
    };
    document.fonts.load('800 320px "Bricolage Grotesque"').then(fit, fit);
    return () => {
      dead = true;
    };
  }, []);
  const top = box.y + box.h * (1 - level);
  const wave = (amp: number, len: number) => {
    let d = `M${box.x - len * 2},${top}`;
    for (let x = box.x - len * 2; x < box.x + box.w + len * 2; x += len) d += `q${len / 4},${-amp} ${len / 2},0t${len / 2},0`;
    return `${d}V${box.y + box.h + 20}H${box.x - len * 2}Z`;
  };
  return (
    <svg className="sunk" viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="img" aria-label="Unlock">
      <defs>
        <clipPath id="name">
          <text x="0" y="0" ref={text}>
            Unlock
          </text>
        </clipPath>
        <linearGradient id="dry" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f0b48f" stopOpacity="0.5" />
          <stop offset="0.5" stopColor="#8e6f74" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id="wet" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={top} y2={box.y + box.h}>
          <stop offset="0" stopColor="#2b8a90" />
          <stop offset="1" stopColor="#0a2733" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <g clipPath="url(#name)">
        <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="url(#dry)" />
        <path className="swell slow" d={wave(9, 200)} fill="#2b8a90" opacity="0.35" />
        <path className="swell" d={wave(7, 200)} fill="url(#wet)" />
      </g>
    </svg>
  );
}

export function Footer({ level }: { level: number }) {
  return (
    <footer className="foot">
      <div className="foot-top">
        <div className="foot-about">
          <span className="brand">
            <Wordmark />
          </span>
          <p>Buy the pre-IPO token, short the share, and hold the gap between them until unlock day.</p>
        </div>
        <nav aria-label="Markets">
          <b>Markets</b>
          {MARKETS.map((m) => (
            <a key={m.key} href={`/app/${m.key}`} onClick={(e) => link(e, `/app/${m.key}`)}>
              {m.company}
            </a>
          ))}
          <a href="/app" onClick={(e) => link(e, "/app")}>
            Try it on paper
          </a>
        </nav>
        <nav aria-label="Learn">
          <b>Learn</b>
          <a href="#how" data-at="0.4">
            How it works
          </a>
          <a href="/docs" onClick={(e) => link(e, "/docs")}>
            Docs
          </a>
          <a href="#numbers">The $40 test</a>
          <a href="#risks">Risks</a>
        </nav>
      </div>
      <Sunk level={level} />
      <div className="foot-end">
        <span>Prices from CoinGecko. Trades on Jupiter and Phoenix.</span>
        <span>Not investment advice. Phoenix doesn't serve US persons.</span>
      </div>
    </footer>
  );
}
