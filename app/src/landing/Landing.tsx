import { useEffect, useMemo, useRef, useState } from "react";
import Lenis from "lenis";
import { Scene, type Stage } from "./Scene";
import { buildStory, dayAt } from "./story";
import { CG_LOGO } from "../ui/CG";
import { Mark } from "../ui/Logo";
import { link } from "../lib/router";
import { MARKETS } from "../chain/markets";
import { gapHistory, livePrices } from "../lib/cg";
import { usd, pct } from "../lib/format";
import "./landing.css";

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const fit = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));
const ANT = MARKETS[0];
const fmt = (ts: number, year = true) => new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) });
const money = (v: number) => "$" + Math.round(v).toLocaleString("en-US");
const days = (ts: number) => Math.max(0, Math.round((ANT.unlock - ts) / 86_400));

type Px = { pre: number; listed: number };

function useLive() {
  const [v, setV] = useState<Record<string, Px>>({});
  useEffect(() => {
    let dead = false;
    const load = () =>
      MARKETS.forEach((m) =>
        livePrices(m)
          .then((p) => !dead && p.pre && p.listed && setV((x) => ({ ...x, [m.key]: { pre: p.pre, listed: p.listed } })))
          .catch(() => {}),
      );
    load();
    const t = setInterval(load, 30_000);
    return () => ((dead = true), clearInterval(t));
  }, []);
  return v;
}

export default function Landing() {
  const live = useLive();
  const a = live.anthropic;
  const start = useMemo(() => a ?? { pre: 77.5, listed: 116.5 }, [a ? Math.round(a.pre * 4) : 0, a ? Math.round(a.listed * 4) : 0]);
  const story = useMemo(() => buildStory({ ...start, now: Math.floor(Date.now() / 1000), unlock: ANT.unlock }), [start]);
  const bottom = useMemo(() => story.reduce((m, d) => (d.listed < m.listed ? d : m), story[0]), [story]);
  const end = story[story.length - 1];
  const gap0 = 1 - start.pre / start.listed;

  const stage = useRef<Stage>({ intro: 0, lock: 0, fill: 0, ratio0: 1 - gap0, paid: 0, mx: 0, my: 0, narrow: false });
  stage.current.ratio0 = 1 - gap0;
  const storyRef = useRef(story);
  storyRef.current = story;
  const acts = useRef<(HTMLElement | null)[]>([]);
  const after = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const chrome = useRef<HTMLElement>(null);
  const pins = { share: useRef<HTMLDivElement>(null), token: useRef<HTMLDivElement>(null), gap: useRef<HTMLDivElement>(null) };
  const r = {
    share: useRef<HTMLElement>(null),
    token: useRef<HTMLElement>(null),
    gap: useRef<HTMLElement>(null),
    gapTag: useRef<HTMLElement>(null),
    date: useRef<HTMLElement>(null),
    left: useRef<HTMLElement>(null),
    alone: useRef<HTMLElement>(null),
    locked: useRef<HTMLElement>(null),
    filled: useRef<HTMLElement>(null),
    meter: useRef<HTMLDivElement>(null),
    ledger: useRef<HTMLDivElement>(null),
  };
  const [drawing, setDrawing] = useState(true);

  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lenis = new Lenis({ lerp: reduced ? 1 : 0.1, smoothWheel: !reduced });
    let raf = 0, t0 = 0, last = "", drawingNow = true;
    const target = { mx: 0, my: 0 };
    const onMove = (e: PointerEvent) => {
      target.mx = (e.clientX / innerWidth) * 2 - 1;
      target.my = -((e.clientY / innerHeight) * 2 - 1);
    };
    addEventListener("pointermove", onMove);
    const set = (x: { current: HTMLElement | null }, v: string) => x.current && x.current.textContent !== v && (x.current.textContent = v);

    const tick = (time: number) => {
      if (!t0) t0 = time;
      lenis.raf(time);
      const vh = innerHeight;
      const p = acts.current.map((el) => {
        const b = el?.getBoundingClientRect();
        return b ? clamp01(-b.top / Math.max(1, b.height - vh)) : 0;
      });
      const s = stage.current;
      s.intro = Math.max(fit(time - t0, 200, 1800), p[0] > 0.05 ? 1 : 0);
      s.lock = fit(p[1], 0.2, 0.75);
      // time runs from the lock to unlock day across the last two acts
      const t = clamp01(fit(p[2], 0, 1) * 0.72 + fit(p[3], 0, 0.6) * 0.28);
      const d = dayAt(storyRef.current, t);
      const g0 = 1 - s.ratio0;
      s.fill = t >= 0.999 ? 1 : clamp01((g0 - d.gap) / g0);
      s.paid = fit(p[3], 0.6, 0.85);
      s.narrow = innerWidth < 900;
      s.mx += (target.mx - s.mx) * 0.05;
      s.my += (target.my - s.my) * 0.05;

      const key = `${d.ts.toFixed(0)}|${s.lock > 0.5}|${s.paid > 0.5}`;
      if (key !== last) {
        last = key;
        const isEnd = t >= 0.999;
        set(r.share, usd(d.listed));
        set(r.token, usd(isEnd ? d.listed : d.pre));
        set(r.gap, s.paid > 0.5 ? "paid" : pct(d.gap));
        set(r.gapTag, s.paid > 0.5 ? "filled" : s.lock > 0.5 ? "locked" : "the gap");
        set(r.date, isEnd ? fmt(ANT.unlock) : fmt(d.ts));
        set(r.left, isEnd ? "unlock day" : `${days(d.ts)} days left`);
        set(r.alone, money(d.alone));
        set(r.locked, money(d.locked));
        set(r.filled, `${Math.round(s.fill * 100)}%`);
        r.meter.current?.style.setProperty("--f", String(s.fill));
        r.alone.current?.toggleAttribute("data-down", d.alone < 1000);
        pins.gap.current?.toggleAttribute("data-locked", s.lock > 0.5);
        pins.gap.current?.toggleAttribute("data-paid", s.paid > 0.5);
      }

      const top = after.current?.getBoundingClientRect().top ?? 1e9;
      if (layer.current) {
        const o = 1 - fit(top, vh * 0.75, vh * 0.1);
        layer.current.style.opacity = String(o);
        const want = o > 0.01;
        if (want !== drawingNow) setDrawing((drawingNow = want));
      }
      r.ledger.current?.toggleAttribute("data-on", t > 0.002 && top > vh * 0.85);
      chrome.current?.toggleAttribute("data-solid", scrollY > 30);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const jump = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest("a[href^='#']") as HTMLAnchorElement | null;
      const to = el && document.querySelector(el.getAttribute("href")!);
      if (to) {
        e.preventDefault();
        lenis.scrollTo(to as HTMLElement, { offset: -70 });
      }
    };
    document.addEventListener("click", jump);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("pointermove", onMove);
      document.removeEventListener("click", jump);
      lenis.destroy();
    };
  }, []);

  return (
    <main className="landing">
      <div className="sky" aria-hidden />
      <div className="scene-layer" ref={layer} aria-hidden>
        <Scene stage={stage} pins={pins} active={drawing} />
        <div className="pins">
          <div className="pin pin-share" ref={pins.share}>
            <span>ANT share</span>
            <b ref={r.share}>{usd(start.listed)}</b>
          </div>
          <div className="pin pin-token" ref={pins.token}>
            <span>Token</span>
            <b ref={r.token}>{usd(start.pre)}</b>
          </div>
          <div className="pin pin-gap" ref={pins.gap}>
            <span ref={r.gapTag}>the gap</span>
            <b ref={r.gap}>{pct(gap0)}</b>
          </div>
        </div>
      </div>

      <header className="chrome" ref={chrome}>
        <a className="brand" href="/" onClick={(e) => link(e, "/")}>
          <Mark size={24} /> Unlock
        </a>
        <nav className="chrome-nav">
          <a href="#how">How it works</a>
          <a href="#numbers">Numbers</a>
          <a href="#risks">Risks</a>
        </nav>
        <span className="chrome-live">
          <img src={CG_LOGO} alt="" /> ANT <b>{a ? usd(a.listed) : "…"}</b>
          <i /> Token <b>{a ? usd(a.pre) : "…"}</b>
        </span>
        <a className="btn" href="/app" onClick={(e) => link(e, "/app")}>
          Open app
        </a>
      </header>

      <div className="ledger" ref={r.ledger}>
        <div className="ledger-top">
          <b ref={r.date}>{fmt(story[0].ts)}</b>
          <span ref={r.left}>{days(story[0].ts)} days left</span>
        </div>
        <div className="meter" ref={r.meter}>
          <i />
          <span>
            Gap filled <b ref={r.filled}>0%</b>
          </span>
        </div>
        <div className="ledger-row">
          <span>$1,000 in the token alone</span>
          <b ref={r.alone}>$990</b>
        </div>
        <div className="ledger-row lock">
          <span>$1,000 locked with Unlock</span>
          <b ref={r.locked}>$989</b>
        </div>
        <p className="ledger-note">One made-up path for ANT, from today's prices</p>
      </div>

      <section className="act" ref={(el) => (acts.current[0] = el)} style={{ height: "170vh" }}>
        <div className="act-screen">
          <div className="copy">
            <p className="live-pill">
              <span className="dot" /> Live from CoinGecko · {days(Date.now() / 1000)} days to unlock
            </p>
            <h1 className="mega">
              Anthropic,
              <br />
              {Math.round(gap0 * 100)}% off.
            </h1>
            <p className="lede">
              PreStocks' Anthropic token turns into one Anthropic share on {fmt(ANT.unlock)}. Today it costs {usd(start.pre)}, and the share costs {usd(start.listed)}. Unlock locks that gap in one Solana transaction, so the only thing left is for it to fill.
            </p>
            <div className="cta-row">
              <a className="btn btn-lg" href="/app" onClick={(e) => link(e, "/app")}>
                Lock the gap
              </a>
              <a className="btn btn-lg btn-ghost" href="#how">
                How it works
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="act" id="how" ref={(el) => (acts.current[1] = el)} style={{ height: "220vh" }}>
        <div className="act-screen">
          <div className="copy">
            <p className="kicker">01 · The lock</p>
            <h2 className="big">One transaction. Two legs. One gap.</h2>
            <p className="lede">Unlock buys the token on Jupiter and shorts the same number of ANT shares on Phoenix, in one signed transaction. The two legs move against each other, so you hold the gap and not a bet on ANT. The short needs collateral behind it to last until unlock day.</p>
            <ol className="legs">
              <li>
                <b>Check</b> the token's fee, pause, multiplier and freeze rules
              </li>
              <li>
                <b>Buy</b> the token on Jupiter
              </li>
              <li>
                <b>Short</b> ANT on Phoenix, same size
              </li>
              <li>
                <b>Verify</b> both fills and your minimum gap, or nothing happens
              </li>
            </ol>
          </div>
        </div>
      </section>

      <section className="act" ref={(el) => (acts.current[2] = el)} style={{ height: "340vh" }}>
        <div className="act-screen">
          <div className="copy">
            <p className="kicker">02 · The market</p>
            <h2 className="big">ANT can fall {Math.round((1 - bottom.listed / start.listed) * 100)}%. The gap still fills.</h2>
            <p className="lede">
              Scroll through one made-up path: ANT falls hard by {fmt(bottom.ts, false)}, then recovers. At the bottom, $1,000 in the token alone is worth <b className="neg">{money(bottom.alone)}</b>. Locked, it's worth <b className="pos">{money(bottom.locked)}</b>, because the short gains what the token loses, and more.
            </p>
            <p className="lede">The case on the left is the gap you locked. It fills as unlock day gets closer, as long as the short stays open.</p>
          </div>
        </div>
      </section>

      <section className="act" ref={(el) => (acts.current[3] = el)} style={{ height: "260vh" }}>
        <div className="act-screen">
          <div className="copy">
            <p className="kicker">03 · Unlock day</p>
            <h2 className="big">{fmt(ANT.unlock, false)}. Filled.</h2>
            <p className="lede">
              The token becomes a share and the gap is gone. In this path the token alone ends at <b>{money(end.alone)}</b>, which depends entirely on where ANT ends. The locked $1,000 ends at <b className="pos">{money(end.locked)}</b>, set on the day you locked it. Funding on the short moves that a little either way.
            </p>
            <div className="cta-row">
              <a className="btn btn-lg" href="/app" onClick={(e) => link(e, "/app")}>
                Lock today's {pct(gap0, 0)}
              </a>
            </div>
          </div>
        </div>
      </section>

      <div className="after" ref={after}>
        <Numbers />
        <History />
        <Risks />
        <Gaps live={live} />
        <footer className="foot">
          <span className="brand">
            <Mark size={20} /> Unlock
          </span>
          <span>Prices from CoinGecko · trades on Jupiter and Phoenix · not investment advice</span>
        </footer>
      </div>
    </main>
  );
}

/* ----------------------------------------------------------------- below the fold */

function Numbers() {
  const stats: [string, string, string][] = [
    ["1", "transaction", "buy, short and both checks, signed once"],
    ["1,110 B", "of 1,232", "fits with room to spare, routed through Meteora DLMM"],
    ["308k CU", "of 1.4M", "compute for the whole lock"],
    ["7", "checks", "4 on the token before money moves, 3 on the fills after"],
  ];
  return (
    <section className="block" id="numbers">
      <p className="kicker">Measured, not promised</p>
      <h2 className="big">A real lock, on a fork of mainnet.</h2>
      <p className="lede wide">Run against the real Jupiter route, the real Phoenix program and the real token on a Surfpool fork of Solana mainnet, Dec 11, 2026.</p>
      <div className="stats">
        {stats.map(([v, u, d]) => (
          <div className="stat" key={u}>
            <b>{v}</b>
            <span className="unit">{u}</span>
            <span>{d}</span>
          </div>
        ))}
      </div>
      <div className="receipt">
        <div className="receipt-head">
          <span>Lock receipt</span>
          <span className="mono">written on chain by the program</span>
        </div>
        {[
          ["Paid", "40.00 USDC"],
          ["Received", "0.5075 ANTHROPIC token"],
          ["Shorted on Phoenix", "0.50 ANT at $116.63"],
          ["Issuer fee", "1%"],
          ["Hedge fees", "$0.0139"],
        ].map(([k, v]) => (
          <div className="receipt-row" key={k}>
            <span>{k}</span>
            <b className="mono">{v}</b>
          </div>
        ))}
        <div className="receipt-row total">
          <span>Gap locked</span>
          <b className="mono">32.41%</b>
        </div>
      </div>
    </section>
  );
}

function History() {
  const [rows, setRows] = useState<{ t: number; gap: number }[]>([]);
  useEffect(() => {
    gapHistory(ANT)
      .then((x) => setRows(x.map((r) => ({ t: r.t, gap: r.gap }))))
      .catch(() => {});
  }, []);
  const W = 1000, Hh = 220;
  const max = Math.max(0.5, ...rows.map((r) => r.gap));
  const path = rows.map((r, i) => `${i ? "L" : "M"}${((i / Math.max(1, rows.length - 1)) * W).toFixed(1)},${(Hh - (r.gap / max) * Hh).toFixed(1)}`).join("");
  const lastGap = rows.length ? rows[rows.length - 1].gap : 0;
  const ms = (t: number) => (t > 1e12 ? t : t * 1000);
  return (
    <section className="block">
      <p className="kicker">
        <img src={CG_LOGO} alt="" /> Built on CoinGecko
      </p>
      <h2 className="big">The gap, every day since ANT listed.</h2>
      <p className="lede wide">The token's price against the share's, day by day, from CoinGecko's market charts. The app uses the same data for the live gap, the pool depth that sizes a lock, the funding on every ANT perp, and the tokens your wallet already holds.</p>
      <div className="chart">
        {rows.length > 1 && (
          <svg viewBox={`0 0 ${W} ${Hh + 30}`} preserveAspectRatio="none">
            <path d={`${path}L${W},${Hh}L0,${Hh}Z`} className="chart-area" />
            <path d={path} className="chart-line" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        <div className="chart-axis mono">
          <span>{rows.length ? new Date(ms(rows[0].t)).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}</span>
          <span>today · {pct(lastGap)}</span>
        </div>
      </div>
      <div className="endpoints mono">
        {["/coins/{id}/market_chart", "/simple/price", "/rwas/list", "/rwas/{id}/tickers", "/onchain/…/pools", "/derivatives", "/onchain/wallets/{a}/balances"].map((e) => (
          <span key={e}>{e}</span>
        ))}
      </div>
    </section>
  );
}

function Risks() {
  const items: [string, string][] = [
    ["Conversion", "It only pays if PreStocks delivers the shares at unlock. Their attestations say they are not audits."],
    ["Issuer controls", "The mint has a permanent delegate and a freeze authority. Unlock checks the rules when you lock, not after."],
    ["Funding", "The short pays or earns funding every hour, which moves the result a little."],
    ["Margin", "If ANT climbs past your collateral, Phoenix liquidates the short and the lock is gone. The app shows that price before you open."],
    ["Access", "Phoenix is gated and does not serve US persons."],
  ];
  return (
    <section className="block" id="risks">
      <p className="kicker">Read this first</p>
      <h2 className="big">What can still go wrong.</h2>
      <div className="risks">
        {items.map(([k, v]) => (
          <div key={k}>
            <b>{k}</b>
            <p>{v}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function Gaps({ live }: { live: Record<string, Px> }) {
  return (
    <section className="block">
      <h2 className="big">Today's gaps.</h2>
      <div className="gaps">
        {MARKETS.map((m) => {
          const v = live[m.key];
          const g = v ? 1 - v.pre / v.listed : 0;
          return (
            <a key={m.key} className="gap-card" href={`/app/${m.key}`} onClick={(e) => link(e, `/app/${m.key}`)}>
              <span className="gc-name">{m.company}</span>
              <span className="gc-gap mono">{v ? pct(g) : "…"}</span>
              <span className="gc-bar">
                <i style={{ height: `${v ? (1 - g) * 100 : 70}%` }} />
                <i />
              </span>
              <span className="gc-sub mono">
                {v ? `${usd(v.pre)} token · ${usd(v.listed)} share` : ""}
                <br />
                converts {fmt(m.unlock)}
              </span>
              <span className="gc-go">Open {m.company} →</span>
            </a>
          );
        })}
      </div>
    </section>
  );
}
