import { useEffect, useMemo, useRef, useState } from "react";
import Lenis from "lenis";
import { Scene, type Stage } from "./Scene";
import { Wordmark } from "../ui/Logo";
import { CG, CG_LOGO } from "../ui/CG";
import { GapChart } from "../ui/GapChart";
import { link } from "../lib/router";
import { MARKETS } from "../chain/markets";
import { gapHistory, livePrices } from "../lib/cg";
import { gapModel } from "../lib/model";
import { usd, pct, date } from "../lib/format";
import "./landing.css";

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Where the 3D pair sits in each act: opposite the copy. */
const SIDES = [3.1, -3.1, 3.1, -3.1, 3.1];

type Live = { pre: number; listed: number; gap: number; apr: number; fail: number; days: number };

function useLiveGaps() {
  const [v, setV] = useState<Record<string, Live>>({});
  useEffect(() => {
    let dead = false;
    const load = () =>
      MARKETS.forEach((m) =>
        livePrices(m)
          .then((p) => {
            if (dead || !p.pre || !p.listed) return;
            const g = gapModel({ pre: p.pre, listed: p.listed, ratio: m.ratio, unlock: m.unlock, feeBps: 100 });
            setV((x) => ({ ...x, [m.key]: { pre: p.pre, listed: p.listed, gap: g.gap, apr: g.apr, fail: g.failOdds, days: g.days } }));
          })
          .catch(() => {}),
      );
    load();
    const t = setInterval(load, 20_000);
    return () => ((dead = true), clearInterval(t));
  }, []);
  return v;
}

export default function Landing() {
  const stage = useRef<Stage>({ promise: 0, risk: 0, lock: 0, unlock: 0, mx: 0, my: 0, side: 3.1 });
  const acts = useRef<(HTMLElement | null)[]>([]);
  const after = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState(true);
  const live = useLiveGaps();
  const a = live.anthropic;

  useEffect(() => {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lenis = new Lenis({ lerp: reduced ? 1 : 0.13, smoothWheel: !reduced });
    let raf = 0;
    let drawingNow = true;
    const target = { mx: 0, my: 0 };
    const onMove = (e: PointerEvent) => {
      target.mx = (e.clientX / innerWidth) * 2 - 1;
      target.my = -((e.clientY / innerHeight) * 2 - 1);
    };
    addEventListener("pointermove", onMove);
    const tick = (time: number) => {
      lenis.raf(time);
      const vh = innerHeight;
      const rects = acts.current.map((el) => el?.getBoundingClientRect());
      const prog = rects.map((r) => (r ? clamp01(-r.top / Math.max(1, r.height - vh)) : 0));
      const s = stage.current;
      s.promise = clamp01(prog[0] * 0.25 + prog[1] * 1.1);
      s.risk = clamp01(prog[2] * 1.2);
      s.lock = clamp01(prog[3] * 1.15);
      s.unlock = clamp01(prog[4] * 1.15);
      const mid = rects.findIndex((r) => r && r.top <= vh * 0.5 && r.bottom > vh * 0.5);
      s.side = innerWidth < 960 ? 0 : SIDES[mid < 0 ? 4 : mid];
      s.mx += (target.mx - s.mx) * 0.05;
      s.my += (target.my - s.my) * 0.05;
      document.querySelector(".chrome")?.classList.toggle("scrolled", scrollY > 30);
      if (after.current && layer.current) {
        const o = clamp01(after.current.getBoundingClientRect().top / vh);
        layer.current.style.opacity = String(o);
        const want = o > 0.01;
        if (want !== drawingNow) setDrawing((drawingNow = want));
      }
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

  const n = (v?: number, f = pct) => (v == null ? "…" : f(v));
  const ant = MARKETS[0];

  return (
    <div className="landing">
      <div className="aurora" aria-hidden>
        <i />
      </div>
      <div className="grain" aria-hidden />
      <div className="scene-layer" ref={layer} aria-hidden>
        <Scene stage={stage} active={drawing} company="Anthropic" />
      </div>
      <Chrome />

      {/* 1 — the hook */}
      <section className="act" ref={(el) => (acts.current[0] = el)}>
        <div className="act-screen">
          <div className="copy left">
            <div className="kicker">
              <span className="dot" /> Live from <img src={CG_LOGO} alt="" className="kicker-cg" /> CoinGecko
            </div>
            <h1 className="mega">
              Anthropic, at <span className="grad-text">{a ? `${Math.round((a.pre / a.listed) * 100)}¢` : "…"}</span>
              <br />
              on the dollar.
            </h1>
            <p className="lede">
              A pre-IPO token that turns into one Anthropic share on {date(ant.unlock)} trades at <b className="pre">{n(a?.pre, usd)}</b>. The share itself trades at <b className="listed">{n(a?.listed, usd)}</b>. Unlock locks the difference in one Solana transaction.
            </p>
            <div className="cta-row">
              <a className="btn btn-lg btn-grad" href="/app" onClick={(e) => link(e, "/app")}>
                Open the app
              </a>
              <a className="btn btn-lg btn-ghost" href="#how">
                How it works
              </a>
            </div>
            <GapTape live={live} />
          </div>
        </div>
      </section>

      {/* 2 — the promise */}
      <section className="act" id="how" ref={(el) => (acts.current[1] = el)}>
        <div className="act-screen">
          <div className="copy right">
            <div className="step">01 · The promise</div>
            <h2 className="big">
              One token.
              <br />
              One share. <span className="serif-i">Later.</span>
            </h2>
            <p className="lede">
              PreStocks' Anthropic token is set to convert 1:1 into the listed share when the lock-up ends on <b>{date(ant.unlock)}</b>. Until then it trades on its own, and it trades cheap.
            </p>
            <div className="facts">
              <Fact k="Gap today" v={n(a?.gap)} tone="pos" />
              <Fact k="Days to unlock" v={a ? Math.round(a.days).toString() : "…"} />
              <Fact k="If it converts" v={a ? `${pct(a.apr, 0)} / yr` : "…"} tone="gold" />
            </div>
          </div>
        </div>
      </section>

      {/* 3 — the risk */}
      <section className="act" ref={(el) => (acts.current[2] = el)}>
        <div className="act-screen">
          <div className="copy left">
            <div className="step">02 · The catch</div>
            <h2 className="big">
              Buy it alone and
              <br />
              you're <span className="serif-i">betting on the stock.</span>
            </h2>
            <p className="lede">
              The token moves with Anthropic's share price. If ANT falls 30% before unlock, the discount you bought is gone. Most holders today carry exactly that risk: about 19k wallets hold real balances, roughly $3.9M in total.
            </p>
            <ul className="ticks">
              <li>The gap is the return you want.</li>
              <li>The share price is the risk you don't.</li>
              <li>Keep the first, remove the second.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* 4 — the lock */}
      <section className="act act-long" ref={(el) => (acts.current[3] = el)}>
        <div className="act-screen">
          <div className="copy right">
            <div className="step">03 · The lock</div>
            <h2 className="big">
              Buy the token.
              <br />
              Short the stock.
              <br />
              <span className="grad-text">One transaction.</span>
            </h2>
            <p className="lede">Unlock puts both legs and an onchain check into a single Solana transaction. If any part fails, nothing happens and your USDC stays where it was.</p>
            <ol className="tx-steps">
              <li>
                <b>Guard</b>
                <span>Our program reads the token's own rules: issuer fee, pause switch, unit multiplier. Outside your limits, it stops.</span>
              </li>
              <li>
                <b>Buy</b>
                <span>Jupiter routes USDC into the pre-IPO token.</span>
              </li>
              <li>
                <b>Short</b>
                <span>Phoenix shorts the same number of ANT shares, filled in full or not at all.</span>
              </li>
              <li>
                <b>Verify</b>
                <span>The program checks what actually arrived and the size of the short, recomputes the gap, and writes your lock receipt.</span>
              </li>
            </ol>
          </div>
        </div>
      </section>

      {/* 5 — the unlock */}
      <section className="act" ref={(el) => (acts.current[4] = el)}>
        <div className="act-screen">
          <div className="copy left">
            <div className="step">04 · The unlock</div>
            <h2 className="big">
              The stock can do
              <br />
              anything. <span className="serif-i">The gap stays yours.</span>
            </h2>
            <p className="lede">
              Up or down, the token and the short move together. At unlock, convert the token, close the short, and what is left is the gap you locked, less fees and funding. Want out earlier? Unwind both legs in one transaction, any time.
            </p>
            <Payoff gap={a?.gap} />
          </div>
        </div>
      </section>

      <div ref={after} className="after">
        <DataSection />
        <GuardSection />
        <RiskSection />
        <End live={live} />
        <Footer />
      </div>
    </div>
  );
}

function Chrome() {
  return (
    <header className="chrome">
      <a href="/" onClick={(e) => link(e, "/")}>
        <Wordmark />
      </a>
      <nav>
        <a href="#how">How it works</a>
        <a href="#data">CoinGecko data</a>
        <a href="#guard">The Guard</a>
        <a href="#risks">Risks</a>
      </nav>
      <a className="btn btn-sm" href="/app" onClick={(e) => link(e, "/app")}>
        Open app
      </a>
    </header>
  );
}

function Fact({ k, v, tone = "" }: { k: string; v: string; tone?: string }) {
  return (
    <div className="fact">
      <span>{k}</span>
      <b className={`mono ${tone}`}>{v}</b>
    </div>
  );
}

function GapTape({ live }: { live: Record<string, Live> }) {
  return (
    <div className="tape">
      {MARKETS.map((m) => {
        const v = live[m.key];
        return (
          <a key={m.key} className="tape-row" href={`/app/${m.key}`} onClick={(e) => link(e, `/app/${m.key}`)}>
            <span className="tape-name">
              <i style={{ background: m.color }} />
              {m.company}
            </span>
            <span className="mono faint">{v ? `${usd(v.pre)} vs ${usd(v.listed)}` : "…"}</span>
            <span className="mono pos">{v ? `${pct(v.gap)} gap` : ""}</span>
          </a>
        );
      })}
      <div className="tape-src">
        <CG what="prices" />
      </div>
    </div>
  );
}

/** What $1,000 locked today ends as, across different share prices at unlock. Flat, because both legs cancel. */
function Payoff({ gap }: { gap?: number }) {
  const g = gap ?? 0.3;
  const moves = [-0.4, -0.2, 0, 0.2, 0.4];
  const unhedged = moves.map((mv) => 1000 * ((1 + mv) / (1 - g)) * 0.98 - 1000);
  const locked = 1000 * (1 / (1 - g)) * 0.98 - 1000 - 1000 * 0.0007;
  const max = Math.max(...unhedged.map(Math.abs), Math.abs(locked));
  return (
    <div className="payoff">
      <div className="payoff-head">
        <span>$1,000 in, share price moves by…</span>
        <span className="legend">
          <i className="sw sw-pre" /> token alone <i className="sw sw-gap" /> locked
        </span>
      </div>
      {moves.map((mv, i) => (
        <div className="payoff-row" key={mv}>
          <span className="mono">{mv > 0 ? "+" : ""}{Math.round(mv * 100)}%</span>
          <div className="bars">
            <div className={`bar pre ${unhedged[i] < 0 ? "neg-bar" : ""}`} style={{ width: `${(Math.abs(unhedged[i]) / max) * 50}%`, [unhedged[i] < 0 ? "right" : "left"]: "50%" } as any} />
            <div className="bar gap" style={{ width: `${(Math.abs(locked) / max) * 50}%`, left: "50%" }} />
          </div>
          <span className="mono pos">{usd(locked, 0)}</span>
        </div>
      ))}
      <p className="fine">Gross of funding on the short. Assumes the token converts at unlock; see Risks.</p>
    </div>
  );
}

function DataSection() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof gapHistory>>>([]);
  const m = MARKETS[0];
  useEffect(() => {
    gapHistory(m).then(setRows).catch(() => {});
  }, []);
  const ipo = useMemo(() => [{ t: Date.parse(m.ipo), label: "ANT lists" }], []);
  return (
    <section className="section" id="data">
      <div className="section-head">
        <div className="step">
          <img src={CG_LOGO} alt="" className="kicker-cg" /> Powered by CoinGecko
        </div>
        <h2 className="big">CoinGecko finds the gap and prices it.</h2>
        <p className="lede">Every number in Unlock comes from CoinGecko's API: the pre-IPO token, the listed share, every perp on it, the pools, the holders. The program then checks the trade itself on Solana.</p>
      </div>
      <div className="data-grid">
        <div className="card chart-card">
          <div className="card-head">
            <b>Anthropic: pre-IPO token vs listed share</b>
            <CG what="/coins/{id}/market_chart" />
          </div>
          <GapChart rows={rows} unlock={m.unlock} marks={ipo} />
        </div>
        <div className="card endpoints">
          <b>What each endpoint does</b>
          {[
            ["/rwas/list", "Finds every pre-IPO asset CoinGecko tracks, and which ones already list."],
            ["/coins/{id}/market_chart", "A year of daily prices for both sides: the gap's whole history."],
            ["/simple/price", "Live prices, every 15 seconds, for the gap header."],
            ["/rwas/{id}/tickers", "Where the token trades, with spreads and volume."],
            ["/onchain/…/tokens/{t}/pools", "Pool depth on Solana: how much you can lock before price impact."],
            ["/derivatives", "Every perp on the listed share, across venues: price, funding, open interest."],
            ["/onchain/wallets/{a}/balances", "Finds pre-IPO tokens you already hold, so you can hedge them."],
          ].map(([p, d]) => (
            <div className="ep" key={p}>
              <code>{p}</code>
              <span>{d}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function GuardSection() {
  return (
    <section className="section" id="guard">
      <div className="section-head">
        <div className="step">The Guard</div>
        <h2 className="big">The issuer can change the token. The Guard checks it first.</h2>
        <p className="lede">Pre-IPO tokens are Token-2022 mints with switches the issuer controls. Unlock's program reads them inside your transaction, before any money moves.</p>
      </div>
      <div className="guard-grid">
        {[
          ["Transfer fee", "Currently 1% each way. It was 5% earlier. You set the most you will pay; above it, the lock stops."],
          ["Pause", "The issuer can pause all transfers. A paused token can't be locked."],
          ["Unit multiplier", "1 Anthropic token on screen is 10 raw units onchain. If the multiplier changes, your lock is sized wrong, so it stops."],
          ["Frozen account", "If your token account is frozen, the lock stops."],
          ["Both fills", "After the swap and the short, the program measures what you actually received and how much you shorted. A mismatch reverts everything."],
          ["Your minimum gap", "The gap is recomputed onchain from Phoenix's mark price. Below your minimum, nothing happens."],
        ].map(([h, p]) => (
          <div className="card guard" key={h}>
            <b>{h}</b>
            <p>{p}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function RiskSection() {
  return (
    <section className="section" id="risks">
      <div className="section-head">
        <div className="step">Risks</div>
        <h2 className="big">Locked doesn't mean risk-free.</h2>
        <p className="lede">The gap is real because the risks are real. This is what it pays you for.</p>
      </div>
      <div className="risk-list">
        {[
          ["Conversion", "The token pays out only if PreStocks delivers the shares at unlock. Their attestations (BlockOffice, mid-2026) say clearly that they are not audits. The gap prices this risk; the app shows the market's implied odds."],
          ["Issuer controls", "The mint has a permanent delegate and freeze authority. The Guard checks the rules at entry; it can't stop the issuer later."],
          ["Funding", "Holding the short costs or earns funding every hour on Phoenix. The app shows the recent average and its effect on your return."],
          ["Margin", "The short needs collateral on Phoenix. If ANT rallies hard, top it up or unwind. Your token gains the same amount, but it isn't margin."],
          ["Access", "Phoenix is a gated exchange and doesn't serve US persons. You need a Phoenix account with USDC collateral to lock."],
        ].map(([h, p]) => (
          <div className="risk" key={h}>
            <b>{h}</b>
            <p>{p}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function End({ live }: { live: Record<string, Live> }) {
  return (
    <section className="section end">
      <h2 className="mega">
        Find the gap.
        <br />
        <span className="grad-text">Lock it.</span>
      </h2>
      <div className="end-cards">
        {MARKETS.map((m) => {
          const v = live[m.key];
          return (
            <a key={m.key} className="end-card" href={`/app/${m.key}`} onClick={(e) => link(e, `/app/${m.key}`)} style={{ ["--c" as any]: m.color }}>
              <span className="faint">{m.company} · unlocks {date(m.unlock)}</span>
              <b className="mono">{v ? pct(v.gap) : "…"}</b>
              <span>gap today →</span>
            </a>
          );
        })}
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="foot">
      <Wordmark />
      <span className="faint">Data from CoinGecko. Trades on Jupiter and Phoenix. Not investment advice.</span>
      <CG />
    </footer>
  );
}
