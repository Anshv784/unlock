import { useEffect, useRef, useState } from "react";
import type { Film } from "../landing/film/Film";
import { conn } from "../chain/conn";
import { FORK_TRADER, IS_FORK } from "../chain/fork";
import { short } from "../lib/format";
import { connect, forkTrader, useWallets, type Connected } from "./wallet";

type Step = { at: "choose"; err?: string } | { at: "asking"; name: string; icon: string } | { at: "in"; w: Connected; sol?: number };
// where the film sits in each step: gates open, half shut while the wallet asks, shut once you're in
const POSE = { choose: 0.362, asking: 0.4, in: 0.437 };
const GET = [
  ["Phantom", "https://phantom.com/download"],
  ["Solflare", "https://www.solflare.com/download/"],
  ["Backpack", "https://backpack.app/download"],
];

/** The lock chamber from the landing page, live. Connecting is the gates closing behind you. */
function Chamber({ pose }: { pose: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const want = useRef(pose);
  want.current = pose;
  useEffect(() => {
    let dead = false, raf = 0, film: Film | null = null;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // let the dialog finish opening before the scene is built
    Promise.all([import("../landing/film/Film"), new Promise((r) => setTimeout(r, 500))]).then(([{ Film }]) => {
      if (dead || !canvas.current) return;
      try {
        film = new Film(canvas.current, true, still);
      } catch {
        return; // the backdrop colour stands in
      }
      let p = POSE.choose, last = 0, fade = 0, w = 0, h = 0;
      const tick = (now: number) => {
        if (dead || !canvas.current) return;
        raf = requestAnimationFrame(tick);
        const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
        last = now;
        const cw = canvas.current.clientWidth, ch = canvas.current.clientHeight;
        if (!cw || !ch) return;
        if (cw !== w || ch !== h) film!.resize((w = cw), (h = ch));
        p = still ? want.current : p + Math.sign(want.current - p) * Math.min(Math.abs(want.current - p), dt * (0.012 + Math.abs(want.current - p) * 1.6));
        film!.render({ p, ratio: 0.66, level: 0.66, fade: 1, dt });
        // the poster underneath is this same frame, so the film fades in over it
        if (fade < 1) canvas.current.style.opacity = String((fade = Math.min(1, fade + dt * 2)));
      };
      raf = requestAnimationFrame(tick);
    });
    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      film?.dispose();
    };
  }, []);
  return <canvas ref={canvas} style={{ opacity: 0 }} aria-hidden />;
}

export function WalletDialog({ onClose, onConnect }: { onClose: () => void; onConnect: (w: Connected) => void }) {
  const list = useWallets();
  const box = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>({ at: "choose" });
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    if (!box.current?.open) box.current?.showModal();
    return () => {
      live.current = false;
    };
  }, []);

  const arrive = (w: Connected) => {
    if (!live.current) return;
    setStep({ at: "in", w });
    conn.getBalance(w.publicKey).then((b) => live.current && setStep({ at: "in", w, sol: b / 1e9 })).catch(() => {});
    setTimeout(() => {
      onConnect(w);
      if (live.current) onClose();
    }, 2600);
  };
  const pick = async (name: string, icon: string, go: () => Promise<Connected>) => {
    setStep({ at: "asking", name, icon });
    try {
      arrive(await go());
    } catch (e: any) {
      if (live.current) setStep({ at: "choose", err: /reject|denied|cancel/i.test(e?.message ?? "") ? "You closed the request. Pick a wallet to try again." : e?.message || "The wallet didn't answer. Try again." });
    }
  };
  const missing = GET.filter(([n]) => !list.some((w) => w.name.toLowerCase().includes(n.toLowerCase())));

  return (
    <dialog className="dock" ref={box} onClose={onClose} onClick={(e) => e.target === box.current && box.current?.close()} aria-labelledby="dock-title">
      <div className="dock-in">
        <div className="dock-art">
          <Chamber pose={POSE[step.at]} />
        </div>
        <div className="dock-side">
          <button className="dock-x" aria-label="Close" onClick={() => box.current?.close()}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
          {step.at === "choose" && (
            <>
              <h2 id="dock-title">Bring your wallet in.</h2>
              <p>The gates are open. Unlock can't move anything until you sign a transaction.</p>
              {step.err && (
                <p className="dock-err" role="alert">
                  {step.err}
                </p>
              )}
              <div className="dock-list">
                {IS_FORK && (
                  <button
                    onClick={() =>
                      pick("Fork trader", "", async () => {
                        await new Promise((r) => setTimeout(r, 1300));
                        return forkTrader(FORK_TRADER);
                      })
                    }
                  >
                    <span className="dock-icon" aria-hidden>F</span>
                    <span>
                      <b>Fork trader</b>
                      <small>Test wallet with fake USDC</small>
                    </span>
                  </button>
                )}
                {!IS_FORK &&
                  list.map((w) => (
                    <button key={w.name} onClick={() => pick(w.name, w.icon, () => connect(w.wallet))}>
                      <img src={w.icon} alt="" />
                      <span>
                        <b>{w.name}</b>
                        <small>Found in this browser</small>
                      </span>
                    </button>
                  ))}
              </div>
              {!IS_FORK && missing.length > 0 && (
                <p className="dock-get">
                  {list.length ? "Or get " : "No Solana wallet found here. Get "}
                  {missing.map(([n, u], i) => (
                    <span key={n}>
                      {i ? (i === missing.length - 1 ? " or " : ", ") : ""}
                      <a href={u} target="_blank" rel="noreferrer">
                        {n}
                      </a>
                    </span>
                  ))}
                  .
                </p>
              )}
              <button className="dock-skip" onClick={() => box.current?.close()}>
                {IS_FORK ? "Just look around" : "Trade on paper, no wallet"}
              </button>
            </>
          )}
          {step.at === "asking" && (
            <>
              <h2 id="dock-title">{step.name === "Fork trader" ? "Coming in…" : `Approve it in ${step.name}.`}</h2>
              <p>The gates close once you do.</p>
              <div className="dock-wait" aria-hidden>
                <i />
              </div>
              {step.name !== "Fork trader" && (
                <button className="dock-skip" onClick={() => setStep({ at: "choose" })}>
                  Pick another wallet
                </button>
              )}
            </>
          )}
          {step.at === "in" && (
            <div role="status">
              <h2 id="dock-title">You're in.</h2>
              <p>
                <b className="mono">{short(step.w.publicKey.toBase58(), 5)}</b>
                {step.sol != null ? ` with ${step.sol.toFixed(2)} SOL` : ""}
              </p>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
