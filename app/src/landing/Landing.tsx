import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Lenis from "lenis";
import { CUE, Film, clamp01, fit } from "./film/Film";
import { buildStory, dayAt } from "./story";
import { Footer, Gaps, Proof, Risks, fmt, type Px } from "./Below";
import { CG_LOGO } from "../ui/CG";
import { Wordmark } from "../ui/Logo";
import { link } from "../lib/router";
import { MARKETS } from "../chain/markets";
import { livePrices } from "../lib/cg";
import { usd, pct } from "../lib/format";
import "./landing.css";

/**
 * One canal lock, filmed in one take and driven by scroll. Water heights are to scale with live prices:
 * the lake is one ANT share, the low water is what the token costs today.
 */
const ANT = MARKETS[0];
const money = (v: number) => "$" + Math.round(v).toLocaleString("en-US");
const days = (ts: number) => Math.max(0, Math.round((ANT.unlock - ts) / 86_400));

// when each caption is on screen, in scroll position 0..1
const ACTS: [number, number][] = [
  [-1, 0.085],
  [0.15, 0.272],
  [0.338, 0.448],
  [0.5, 0.655],
  [0.7, 0.79],
  [0.9, 2],
];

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

  const storyRef = useRef(story);
  storyRef.current = story;
  const ratio = useRef(1 - gap0);
  ratio.current = 1 - gap0;

  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const reel = useRef<HTMLElement>(null);
  const bar = useRef<HTMLElement>(null);
  const sink = useRef<HTMLDivElement>(null);
  const acts = useRef<(HTMLElement | null)[]>([]);
  const pinT = useRef<HTMLDivElement>(null);
  const pinS = useRef<HTMLDivElement>(null);
  const ledger = useRef<HTMLDivElement>(null);
  const rDate = useRef<HTMLElement>(null), rLeft = useRef<HTMLElement>(null), rAnt = useRef<HTMLElement>(null), rAlone = useRef<HTMLElement>(null), rLocked = useRef<HTMLElement>(null);
  const [flat, setFlat] = useState(false); // no WebGL: the words still work

  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lite = innerWidth < 900 || matchMedia("(pointer: coarse)").matches;
    const lenis = new Lenis({ lerp: still ? 1 : 0.075, smoothWheel: !still });
    let film: Film | null = null;
    let raf = 0, last = 0, begun = 0, level = ratio.current, w = 0, h = 0, mx = 0, my = 0, tx = 0, ty = 0;
    let dead = false;
    const set = (el: HTMLElement | null, v: string) => el && el.textContent !== v && (el.textContent = v);

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      tx = (e.clientX / innerWidth) * 2 - 1;
      ty = -((e.clientY / innerHeight) * 2 - 1);
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      lenis.raf(now);
      const dt = last ? (now - last) / 1000 : 0.016;
      last = now;
      const vh = innerHeight;
      if (!reel.current || !stage.current) return; // the page is being left
      const box = reel.current.getBoundingClientRect();
      const p = clamp01(-box.top / Math.max(1, box.height - vh));
      const covered = box.bottom <= 4;
      bar.current?.toggleAttribute("data-solid", box.bottom < 60);
      if (sink.current) sink.current.style.opacity = fit(p, 0.94, 1).toFixed(3);
      if (stage.current) stage.current.style.visibility = covered ? "hidden" : "visible";

      ACTS.forEach(([from, to], i) => {
        const el = acts.current[i];
        if (!el) return;
        let o = Math.min(from < 0 ? 1 : fit(p, from, from + 0.022), to > 1 ? 1 : 1 - fit(p, to - 0.022, to));
        if (to > 1) o *= fit(box.bottom / vh, 0.5, 0.85); // gone before it reaches the header
        el.style.opacity = o.toFixed(3);
        el.style.setProperty("--rise", `${((1 - o) * (p > (from + to) / 2 ? -1 : 1) * 34).toFixed(1)}px`);
        el.style.visibility = o < 0.01 ? "hidden" : "visible";
      });

      // story time: from the lock to unlock day
      const t = fit(p, CUE.rise[0], CUE.rise[1]);
      const d = dayAt(storyRef.current, t);
      const want = 1 - (1 - ratio.current) * Math.pow(1 - t, 0.75);
      level += (want - level) * Math.min(1, dt * 14);
      if (t >= 1 && Math.abs(want - level) < 0.002) level = 1;
      ledger.current?.toggleAttribute("data-on", p > 0.5 && p < 0.655);
      set(rDate.current, fmt(d.ts));
      set(rLeft.current, `${days(d.ts)} days left`);
      set(rAnt.current, usd(d.listed));
      set(rAlone.current, money(d.alone));
      set(rLocked.current, money(d.locked));
      rAlone.current?.toggleAttribute("data-down", d.alone < 950);

      if (!film || covered) return;
      // the canvas, not innerHeight: phone toolbars come and go without resizing it
      const cw = stage.current.clientWidth, ch = stage.current.clientHeight;
      if (cw !== w || ch !== h) film.resize((w = cw), (h = ch));
      if (!begun) begun = now;
      mx += (tx - mx) * 0.04;
      my += (ty - my) * 0.04;
      film.pointer(still ? 0 : mx, still ? 0 : my);
      film.render({ p, ratio: ratio.current, level, fade: still ? 1 : fit(now - begun, 80, 1900), dt });
      const pins = film.pins(ratio.current);
      const show = (1 - fit(p, 0.06, 0.085)) * fit(now - begun, 1500, 2300);
      for (const [el, pin] of [[pinT.current, pins.token], [pinS.current, pins.share]] as const) {
        if (!el) continue;
        el.style.opacity = String(pin.on ? show : 0);
        el.style.transform = `translate3d(${pin.x.toFixed(1)}px,${pin.y.toFixed(1)}px,0)`;
      }
    };

    // let the page paint first, and wait for the fonts stencilled on the gates
    const fonts = Promise.race([Promise.all([document.fonts.load('800 80px "Bricolage Grotesque"'), document.fonts.load('700 60px "JetBrains Mono"')]).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
    fonts.then(() => {
      if (dead) return;
      try {
        film = new Film(canvas.current!, lite, still);
        if (import.meta.env.DEV) (window as any).__film = film;
      } catch (e) {
        console.error(e);
        setFlat(true);
      }
    });
    raf = requestAnimationFrame(tick);
    addEventListener("pointermove", onMove);
    const jump = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest("a[href^='#']") as HTMLAnchorElement | null;
      if (!el) return;
      e.preventDefault();
      if (el.dataset.at) lenis.scrollTo(Number(el.dataset.at) * (reel.current!.offsetHeight - innerHeight), { duration: 3.2 });
      else {
        const to = document.querySelector(el.getAttribute("href")!) as HTMLElement | null;
        if (to) lenis.scrollTo(to, { offset: -70, immediate: true });
      }
    };
    document.addEventListener("click", jump);
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      removeEventListener("pointermove", onMove);
      document.removeEventListener("click", jump);
      lenis.destroy();
      film?.dispose();
    };
  }, []);

  const act = (i: number, cls: string, body: ReactNode) => (
    <section className={`act ${cls}`} ref={(el) => (acts.current[i] = el)}>
      {body}
    </section>
  );

  return (
    <main className="landing">
      <header className="bar" ref={bar}>
        <a className="brand" href="/" onClick={(e) => link(e, "/")}>
          <Wordmark />
        </a>
        <nav>
          <a href="#how" data-at="0.4">
            How it works
          </a>
          <a href="#numbers">Proof</a>
          <a href="#risks">Risks</a>
          <a href="/docs" onClick={(e) => link(e, "/docs")}>
            Docs
          </a>
        </nav>
        <a className="btn" href="/app" onClick={(e) => link(e, "/app")}>
          Open app
        </a>
      </header>

      <section className="reel" ref={reel} data-flat={flat || undefined}>
        <div className="stage" ref={stage}>
          <canvas ref={canvas} aria-hidden />
          <div className="scrim" aria-hidden />
          <div className="sink" ref={sink} aria-hidden />
          <div className="pin" ref={pinT}>
            <b>{usd(start.pre)}</b>
            <span>the token</span>
          </div>
          <div className="pin pin-share" ref={pinS}>
            <b>{usd(start.listed)}</b>
            <span>the share</span>
          </div>

          {act(
            0,
            "hero",
            <>
              <h1>Anthropic, {Math.round(gap0 * 100)}% off.</h1>
              <p>
                The pre-IPO token sits lower than the share it's due to become on {fmt(ANT.unlock)}. Unlock gets you from one level to the other without riding the storm.
              </p>
              <div className="cta">
                <a className="btn btn-lg" href="/app" onClick={(e) => link(e, "/app")}>
                  Lock the gap
                </a>
                <span className="live">
                  <img src={CG_LOGO} alt="" /> Water levels follow live CoinGecko prices
                </span>
              </div>
            </>,
          )}
          {act(
            1,
            "",
            <>
              <h2>Hold the token alone and you ride every wave.</h2>
              <p>You can be right about the gap and still lose money, because the share can fall before unlock day.</p>
            </>,
          )}
          {act(
            2,
            "",
            <>
              <h2>Two gates shut in one transaction.</h2>
              <p>
                Buy the token on Jupiter. Short the same number of ANT shares on Phoenix. One gate alone holds nothing back, so if either side fails, neither happens.
              </p>
            </>,
          )}
          {act(
            3,
            "rise",
            <>
              <h2>Then the water rises.</h2>
              <p>
                Say ANT drops {Math.round((1 - bottom.listed / start.listed) * 100)}% by {fmt(bottom.ts, false)}. Outside, that's a storm. In here the short gains what the token loses, and the gap keeps closing.
              </p>
            </>,
          )}
          {act(
            4,
            "",
            <>
              <h2>Look for the cracks.</h2>
              <ul>
                <li>If ANT climbs past your collateral, the short is liquidated and this gate goes.</li>
                <li>It only pays if PreStocks delivers the shares.</li>
                <li>The issuer can freeze the token or change its fee.</li>
              </ul>
            </>,
          )}
          {act(
            5,
            "finale",
            <>
              <h2>{fmt(ANT.unlock, false)}. The gates open.</h2>
              <p>
                One token becomes one share. In this example $1,000 locked today ends near <b>{money(end.locked)}</b> before funding, wherever ANT goes, as long as the short stays open.
              </p>
              <div className="cta">
                <a className="btn btn-lg" href="/app" onClick={(e) => link(e, "/app")}>
                  Lock today's {pct(gap0, 0)}
                </a>
              </div>
            </>,
          )}

          <div className="ledger" ref={ledger}>
            <div className="ledger-date">
              <b ref={rDate} />
              <span ref={rLeft} />
            </div>
            <dl>
              <div>
                <dt>ANT share</dt>
                <dd ref={rAnt} />
              </div>
              <div>
                <dt>$1,000 in the token alone</dt>
                <dd ref={rAlone} />
              </div>
              <div className="locked">
                <dt>$1,000 locked</dt>
                <dd ref={rLocked} />
              </div>
            </dl>
            <p>A made-up path from today's prices, not a forecast</p>
          </div>
        </div>
      </section>

      <div className="after">
        <Gaps live={live} />
        <Proof />
        <Risks />
        <Footer level={1 - gap0} />
      </div>
    </main>
  );
}
