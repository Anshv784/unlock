import { useCallback, useEffect, useMemo, useState } from "react";
import type { PublicKey } from "@solana/web3.js";
import { Wordmark } from "../ui/Logo";
import { CG, CG_LOGO } from "../ui/CG";
import { Live } from "../ui/Live";
import { GapChart } from "../ui/GapChart";
import { link, navigate } from "../lib/router";
import { MARKETS, marketByKey, type GapMarket } from "../chain/markets";
import { conn, RPC_URL, sendAndConfirm } from "../chain/conn";
import { buildLock, buildUnwind, fetchLocks, marketPda, readMintRules, PROGRAM_ID, type LockAccount, type LockPlan, type MintRules } from "../chain/unlock";
import { readTrader, type TraderState } from "../chain/phoenixRead";
import { useMarket, type MarketData } from "../lib/useMarket";
import { walletBalances, calls } from "../lib/cg";
import { biggestClimb, gapModel, lockedReturn, shortSafety } from "../lib/model";
import { closePaper, paperLocks, planPaper, savePaper, type PaperLock, type PaperPlan } from "../chain/paper";
import { usd, usdShort, pct, signed, num, date, short, txLink, addrLink } from "../lib/format";
import { connect, disconnect, forkTrader, lastWallet, useWallets, type Connected } from "./wallet";
import { FORK_TRADER, IS_FORK, syncFork } from "../chain/fork";
import { ata } from "../chain/unlock";
import { loadTable } from "../chain/table";
import { USDC, TOKEN, TOKEN_2022 } from "../chain/markets";
import "./product.css";

export default function Product({ path }: { path: string }) {
  const key = path.split("/")[2] || "anthropic";
  const m = marketByKey(key);
  const [wallet, setWallet] = useState<Connected | null>(() => (IS_FORK ? forkTrader(FORK_TRADER) : null));
  const [rules, setRules] = useState<MintRules | null>(null);
  const [live, setLive] = useState<{ program: boolean; market: boolean } | null>(null);
  const d = useMarket(m, rules ? { feeBps: rules.feeBps, multiplier: rules.multiplier } : undefined);
  const wallets = useWallets();

  useEffect(() => {
    setRules(null);
    setLive(null);
    let on = true;
    // Nothing can open without these, so keep trying through a dropped request or a rate limit.
    const until = async <T,>(read: () => Promise<T>, set: (v: T) => void) => {
      for (let wait = 1000; on; wait = Math.min(wait * 2, 15_000)) {
        try {
          const v = await read();
          if (on) set(v);
          return;
        } catch {
          await new Promise((r) => setTimeout(r, wait));
        }
      }
    };
    until(() => readMintRules(conn, m.preMint), setRules);
    until(async () => {
      const [p, mk] = await Promise.all([conn.getAccountInfo(PROGRAM_ID), conn.getAccountInfo(marketPda(m.preMint))]);
      return { program: !!p?.executable, market: !!mk };
    }, setLive);
    return () => {
      on = false;
    };
  }, [m.key]);

  useEffect(() => {
    if (IS_FORK) return; // the fork never touches a real wallet
    const name = lastWallet();
    const w = name && wallets.find((x) => x.name === name);
    if (w && !wallet) connect(w.wallet, true).then(setWallet).catch(() => {});
  }, [wallets.length]);

  const pre = d.live?.pre || d.history.at(-1)?.pre || 0;
  const listed = d.phoenix?.mark || d.live?.listed || d.history.at(-1)?.listed || 0;
  const g = pre && listed ? gapModel({ pre, listed, ratio: m.ratio, unlock: m.unlock, feeBps: rules?.feeBps ?? 100 }) : null;

  return (
    <div className="app">
      <header className="topbar">
        <a href="/" onClick={(e) => link(e, "/")}>
          <Wordmark />
        </a>
        <nav className="mkts">
          {MARKETS.map((x) => (
            <a key={x.key} href={`/app/${x.key}`} onClick={(e) => link(e, `/app/${x.key}`)} className={x.key === m.key ? "on" : ""} style={{ ["--c" as any]: x.color }}>
              <i />
              {x.company}
            </a>
          ))}
        </nav>
        <WalletButton wallet={wallet} setWallet={setWallet} />
      </header>

      {IS_FORK && (
        <div className="forkbar">
          <b>Mainnet fork</b> Every account, price and program here is cloned from Solana mainnet at the current slot by Surfpool. Trades run for real on the copy; no real money moves.
        </div>
      )}
      <main className="grid">
        <GapHeader m={m} d={d} g={g} pre={pre} listed={listed} />
        <section className="panel chart-panel">
          <div className="panel-head">
            <b>The gap, day by day</b>
            <CG what="market_chart" />
          </div>
          <GapChart rows={d.history} unlock={m.unlock} marks={[{ t: Date.parse(m.ipo), label: `${m.listedSymbol} lists` }]} height={innerWidth < 640 ? 560 : 300} />
          <HistoryFacts d={d} />
        </section>

        <aside className="side">
          <Ticket m={m} d={d} g={g} rules={rules} wallet={wallet} live={live} />
          <GuardCard rules={rules} />
        </aside>

        <Perps d={d} m={m} />
        <Liquidity d={d} />
        <Positions m={m} wallet={wallet} pre={pre} listed={listed} rules={rules} />
        <Holdings m={m} wallet={wallet} pre={pre} />
        <Sources />
      </main>
      <Toast />
    </div>
  );
}

/* ---------- header ---------- */

function GapHeader({ m, d, g, pre, listed }: { m: GapMarket; d: MarketData; g: ReturnType<typeof gapModel> | null; pre: number; listed: number }) {
  return (
    <section className="gaphead">
      <div className="gh-id">
        <div className="gh-name">
          <i style={{ background: m.color }} />
          <h1>{m.company}</h1>
          <span className="chip">
            <span className="dot" /> live
          </span>
        </div>
        <span className="faint">
          {m.issuer} pre-IPO token → {m.listedSymbol} share, 1:1 on {date(m.unlock)}
        </span>
      </div>
      <Stat label="Pre-IPO token" tone="pre">
        <Live value={pre} fmt={(v) => usd(v)} />
        <small className={d.live && d.live.preChange >= 0 ? "pos" : "neg"}>{d.live ? signed(d.live.preChange) : ""}</small>
      </Stat>
      <Stat label={`${m.listedSymbol} share`} tone="listed">
        <Live value={listed} fmt={(v) => usd(v)} />
        <small className="faint">Phoenix mark</small>
      </Stat>
      <Stat label="Gap" tone="gap" big>
        <Live value={g?.gap ?? 0} fmt={(v) => pct(v, 2)} className="pos" />
      </Stat>
      <Stat label="If it converts">
        <span className="mono gold">{g ? `${pct(g.convertReturn, 1)}` : "—"}</span>
        <small className="faint">{g ? `${pct(g.apr, 0)} a year · ${Math.round(g.days)} days` : ""}</small>
      </Stat>
      <Stat label="Market-implied odds it doesn't">
        <span className="mono">{g ? pct(g.failOdds, 1) : "—"}</span>
        <small className="faint">after fees, at 4.5% cash</small>
      </Stat>
    </section>
  );
}

function Stat({ label, children, tone = "", big = false }: { label: string; children: React.ReactNode; tone?: string; big?: boolean }) {
  return (
    <div className={`stat ${tone} ${big ? "big" : ""}`}>
      <span className="stat-l">{label}</span>
      <div className="stat-v">{children}</div>
    </div>
  );
}

function HistoryFacts({ d }: { d: MarketData }) {
  const h = d.history;
  if (h.length < 2) return null;
  const gaps = h.map((r) => r.gap);
  const now = gaps.at(-1)!;
  const min = Math.min(...gaps), max = Math.max(...gaps);
  const avg30 = gaps.slice(-30).reduce((a, b) => a + b, 0) / Math.min(30, gaps.length);
  const supply0 = h.find((r) => r.supply > 0)?.supply ?? 0;
  const supply1 = h.at(-1)!.supply;
  return (
    <div className="hfacts">
      <div>
        <span>Now</span>
        <b className="mono pos">{pct(now)}</b>
      </div>
      <div>
        <span>30-day average</span>
        <b className="mono">{pct(avg30)}</b>
      </div>
      <div>
        <span>Narrowest</span>
        <b className="mono">{pct(min)}</b>
      </div>
      <div>
        <span>Widest</span>
        <b className="mono">{pct(max)}</b>
      </div>
      <div>
        <span>Token supply, 1 year</span>
        <b className="mono">{supply0 && supply1 ? signed(supply1 / supply0 - 1, 0) : "—"}</b>
      </div>
    </div>
  );
}

/* ---------- wallet ---------- */

function WalletButton({ wallet, setWallet }: { wallet: Connected | null; setWallet: (w: Connected | null) => void }) {
  const list = useWallets();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  if (wallet)
    return (
      <button className="btn btn-sm btn-ghost wallet" onClick={() => disconnect(wallet).then(() => setWallet(null))} title="Disconnect">
        <img src={wallet.icon} alt="" />
        <span className="mono">{short(wallet.publicKey.toBase58())}</span>
      </button>
    );
  return (
    <div className="wallet-wrap">
      <button className="btn btn-sm" onClick={() => setOpen(!open)}>
        Connect wallet
      </button>
      {open && (
        <div className="menu">
          {IS_FORK && (
            <button onClick={() => (setWallet(forkTrader(FORK_TRADER)), setOpen(false))}>
              <span className="g-dot ok" /> Fork trader (has a Phoenix account)
            </button>
          )}
          {!IS_FORK && list.length === 0 && <p className="faint">No Solana wallet found in this browser. Install Phantom, Solflare or Backpack.</p>}
          {!IS_FORK && list.map((w) => (
            <button
              key={w.name}
              onClick={() =>
                connect(w.wallet)
                  .then((c) => (setWallet(c), setOpen(false)))
                  .catch((e) => setErr(e.message))
              }
            >
              <img src={w.icon} alt="" /> {w.name}
            </button>
          ))}
          {err && <p className="neg">{err}</p>}
        </div>
      )}
    </div>
  );
}

/* ---------- the ticket ---------- */

type Phase = { kind: "idle" } | { kind: "paper"; plan: PaperPlan } | { kind: "paper-done" } | { kind: "busy"; msg: string } | { kind: "plan"; plan: LockPlan; sim: { ok: boolean; err?: string; cu?: number }; at: number } | { kind: "done"; sig: string } | { kind: "error"; msg: string; sig?: string };

function Ticket({ m, d, g, rules, wallet, live }: { m: GapMarket; d: MarketData; g: ReturnType<typeof gapModel> | null; rules: MintRules | null; wallet: Connected | null; live: { program: boolean; market: boolean } | null }) {
  const [amount, setAmount] = useState(IS_FORK ? 50 : 100);
  const [minGap, setMinGap] = useState(20);
  const [maxFee, setMaxFee] = useState(1.5);
  const [cover, setCover] = useState(75); // collateral, as % of the short
  const [trader, setTrader] = useState<TraderState | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  useEffect(() => {
    setTrader(null);
    if (wallet) readTrader(conn, wallet.publicKey).then(setTrader).catch(() => {});
  }, [wallet?.publicKey.toBase58()]);
  useEffect(() => setPhase({ kind: "idle" }), [m.key, amount, minGap, maxFee, cover]);
  useEffect(() => setMinGap(m.key === "spacex" ? 10 : 20), [m.key]);

  const funding = d.phoenix?.fundingApr ?? 0;
  const net = g ? lockedReturn(g, funding) : 0;
  const shares = g && d.live ? (amount / d.live.pre) * (1 - (rules?.feeBps ?? 100) / 10_000) * m.ratio : 0;
  const margin = shares * (d.phoenix?.mark ?? 0) * (cover / 100);
  const ready = live?.program && live?.market;
  // Without a wallet, or before the program is on mainnet, the ticket trades on paper.
  const paper = !IS_FORK && (!wallet || (!!live && !ready));
  const safety = shortSafety({ entry: d.phoenix?.mark ?? 0, collateralPct: cover / 100, maxLeverage: m.maxLeverage });
  const climb = useMemo(() => biggestClimb(d.history), [d.history]);

  let block = "";
  if (!paper && !wallet) block = "Connect a wallet to lock";
  else if (!paper && live && !ready) block = "Program not live on mainnet yet";
  else if (!paper && trader && !trader.exists) block = "You need a Phoenix account";
  else if (!paper && trader && trader.collateral < margin) block = `Add ${usd(margin - trader.collateral)} collateral on Phoenix`;
  else if (rules?.paused) block = "The issuer has paused transfers";
  else if (rules && rules.feeBps > maxFee * 100) block = `Issuer fee ${rules.feeBps / 100}% is above your limit`;
  else if (g && g.gap * 100 < minGap) block = `The gap is below your ${minGap}% minimum`;

  const review = async () => {
    if (paper) {
      if (!rules) return;
      setPhase({ kind: "busy", msg: "Quoting Jupiter, testing the short on mainnet…" });
      try {
        setPhase({ kind: "paper", plan: await planPaper({ conn, rpcUrl: RPC_URL, m, usdc: amount, rules, minGap, maxFee, collateralPct: cover / 100 }) });
      } catch (e: any) {
        setPhase({ kind: "error", msg: e.message });
      }
      return;
    }
    if (!wallet) return;
    try {
      setPhase(await prepare(wallet));
    } catch (e: any) {
      setPhase({ kind: "error", msg: e.message });
    }
  };
  /** Build the whole transaction and simulate it. */
  const prepare = async (w: Connected) => {
    setPhase({ kind: "busy", msg: "Routing the buy on Jupiter and sizing the short on Phoenix…" });
    const plan = await buildLock({ conn, rpcUrl: RPC_URL, user: w.publicKey, m, usdc: amount, minGapBps: Math.round(minGap * 100), maxFeeBps: Math.round(maxFee * 100), ownAlts: await loadTable(conn) });
    let s!: Awaited<ReturnType<typeof conn.simulateTransaction>>;
    for (let i = 0; i < (IS_FORK ? 3 : 1); i++) {
      if (IS_FORK) {
        setPhase({ kind: "busy", msg: "Syncing the fork with mainnet…" });
        await syncFork(conn, plan.tx, await forkKeep(w.publicKey, m));
      }
      setPhase({ kind: "busy", msg: "Simulating the whole transaction…" });
      s = await conn.simulateTransaction(plan.tx, { sigVerify: false, replaceRecentBlockhash: true });
      if (!s.value.err) break;
    }
    const err = s.value.err ? (s.value.logs ?? []).find((l) => l.includes("Error Message"))?.split("Error Message: ")[1] ?? JSON.stringify(s.value.err) : undefined;
    return { kind: "plan" as const, plan, sim: { ok: !s.value.err, err, cu: s.value.unitsConsumed }, at: Date.now() };
  };
  const send = async (reviewed: Extract<Phase, { kind: "plan" }>) => {
    if (!wallet) return;
    try {
      // Quotes go stale while a review sits open, so refresh an old one. Your minimum gap still applies.
      const p = Date.now() - reviewed.at > 15_000 ? await prepare(wallet) : reviewed;
      if (!p.sim.ok) return setPhase(p);
      setPhase({ kind: "busy", msg: "Waiting for your wallet…" });
      const signed = await wallet.sign(p.plan.tx);
      setPhase({ kind: "busy", msg: "Sending…" });
      const sig = await sendAndConfirm(signed, () => setPhase({ kind: "busy", msg: "Confirming on Solana…" }));
      setPhase({ kind: "done", sig });
      window.dispatchEvent(new Event("unlock:refresh"));
    } catch (e: any) {
      setPhase({ kind: "error", msg: e.err ? "The price moved before this landed, so both legs were reverted. Only the network fee was spent." : e.message, sig: e.sig });
    }
  };

  return (
    <section className="panel ticket">
      <div className="panel-head">
        <b>Lock the gap</b>
        <span className="chip">{paper ? "paper · live prices" : "1 transaction"}</span>
      </div>

      <label className="field">
        <span>You pay</span>
        <div className="input">
          <input type="number" min={5} step={10} value={amount} onChange={(e) => setAmount(Math.max(0, Number(e.target.value)))} />
          <span className="unit">USDC</span>
        </div>
        <div className="quick">
          {[50, 100, 500, 1000].map((v) => (
            <button key={v} className={amount === v ? "on" : ""} onClick={() => setAmount(v)}>
              ${v}
            </button>
          ))}
        </div>
      </label>

      <div className="legs">
        <div className="leg">
          <span className="leg-n pre-bg">Buy</span>
          <div>
            <b className="mono">{shares ? num(shares / m.ratio, 4) : "—"} {m.preSymbol}</b>
            <span className="faint">on Jupiter at {d.live ? usd(d.live.pre) : "—"}</span>
          </div>
        </div>
        <div className="leg">
          <span className="leg-n listed-bg">Short</span>
          <div>
            <b className="mono">{shares ? num(shares, m.baseLotDecimals) : "—"} {m.listedSymbol}</b>
            <span className="faint">on Phoenix at {d.phoenix ? usd(d.phoenix.mark) : "—"} </span>
          </div>
        </div>
      </div>

      <div className="rows">
        <Row k="Gap at entry" v={g ? pct(g.gap, 2) : "—"} tone="pos" />
        <Row k="Issuer fee, in and out" v={rules ? `${rules.feeBps / 100}% + ${rules.feeBps / 100}%` : "—"} />
        <Row k={`Funding to unlock (${pct(funding, 1)}/yr)`} v={g ? signed(funding * g.years, 2) : "—"} tone={funding >= 0 ? "pos" : "neg"} />
        <Row k="Locked return at unlock" v={g ? `${signed(net)} · ${usd(amount * net)}` : "—"} tone="gold" strong />
        <Row k="On everything you put in" v={g && margin ? `${signed((amount * net) / (amount + margin))} on ${usd(amount + margin, 0)}` : "—"} />
      </div>

      <div className="safety">
        <label className="slider">
          <span>
            Collateral behind the short <b className="mono">{usd(margin, 0)}</b>
          </span>
          <input type="range" min={10} max={150} step={5} value={cover} onChange={(e) => setCover(Number(e.target.value))} aria-label="Collateral behind the short, percent" />
        </label>
        <p className={safety.rise < climb ? "warn" : ""}>
          The short is liquidated if {m.listedSymbol} rises <b>{pct(safety.rise, 0)}</b> to {usd(safety.price, 0)}. Its biggest climb within 30 days so far is <b>{pct(climb, 0)}</b>.
          {safety.rise < climb ? " Add collateral." : ""}
        </p>
      </div>

      <details className="limits">
        <summary>Your limits{paper ? "" : ", checked onchain"}</summary>
        <label className="slider">
          <span>
            Minimum gap <b className="mono">{minGap}%</b>
          </span>
          <input type="range" min={0} max={45} step={1} value={minGap} onChange={(e) => setMinGap(Number(e.target.value))} />
        </label>
        <label className="slider">
          <span>
            Most issuer fee I'll pay <b className="mono">{maxFee}%</b>
          </span>
          <input type="range" min={0} max={5} step={0.25} value={maxFee} onChange={(e) => setMaxFee(Number(e.target.value))} />
        </label>
      </details>

      {phase.kind === "paper" ? (
        <div className="review">
          {phase.plan.checks.map((c) => (
            <div className="g-row" key={c.label}>
              <span className={`g-dot ${c.ok ? "ok" : "warn"}`} />
              <span>{c.label}</span>
              <b className="mono">{c.value}</b>
            </div>
          ))}
          <Row k="Buy" v={`${num(phase.plan.lock.tokens, 4)} ${m.preSymbol}`} />
          <Row k="Route" v={phase.plan.lock.route} />
          <Row k="Short" v={`${num(phase.plan.lock.short, m.baseLotDecimals)} ${m.listedSymbol} at ${usd(phase.plan.lock.entry)}`} />
          <button
            className="btn btn-grad btn-lg full"
            disabled={!phase.plan.ok}
            onClick={() => {
              savePaper(phase.plan.lock);
              setPhase({ kind: "paper-done" });
              window.dispatchEvent(new Event("unlock:refresh"));
            }}
          >
            {phase.plan.ok ? "Open paper lock" : "A check failed, nothing opened"}
          </button>
        </div>
      ) : phase.kind === "paper-done" ? (
        <div className="done">
          <b className="pos">Paper lock open.</b> Follow it under Your locks. No money moved.
        </div>
      ) : phase.kind === "plan" ? (
        <div className="review">
          <Row k="Route" v={phase.plan.route} />
          <Row k="Transaction size" v={`${phase.plan.bytes} / 1232 bytes`} />
          <Row k="Quoted gap" v={pct(phase.plan.gapBps / 10_000, 2)} tone="pos" />
          <Row k="Simulation" v={phase.sim.ok ? `passes · ${num((phase.sim.cu ?? 0) / 1000, 0)}k CU` : phase.sim.err ?? "fails"} tone={phase.sim.ok ? "pos" : "neg"} />
          <button className="btn btn-grad btn-lg full" disabled={!phase.sim.ok} onClick={() => send(phase)}>
            Sign and lock
          </button>
        </div>
      ) : phase.kind === "done" ? (
        <div className="done">
          <b className="pos">Locked.</b> Your receipt is onchain.{" "}
          <a href={txLink(phase.sig)} target="_blank" rel="noreferrer">
            View transaction ↗
          </a>
        </div>
      ) : (
        <button className="btn btn-grad btn-lg full" disabled={!!block || phase.kind === "busy" || amount < 5 || (paper && !rules)} onClick={review}>
          {phase.kind === "busy" ? phase.msg : block || (paper && !rules ? "Reading the issuer's rules…" : `${paper ? "Try it on paper" : "Review lock"} · ${usd(amount, 0)}`)}
        </button>
      )}
      {phase.kind === "error" && (
        <p className="err">
          {phase.msg}{" "}
          {phase.sig && (
            <a href={txLink(phase.sig)} target="_blank" rel="noreferrer">
              tx ↗
            </a>
          )}
        </p>
      )}
      {paper && phase.kind !== "paper-done" && <p className="fine">Paper uses a live Jupiter quote and tests the short against Phoenix on mainnet. Nothing is signed or sent. The onchain program runs on a mainnet fork; the README shows how to start it.</p>}
      {trader?.exists && (
        <p className="fine">
          Phoenix collateral <b className="mono">{usd(trader.collateral)}</b> ·{" "}
          <a href="https://app.phoenix.trade" target="_blank" rel="noreferrer">
            manage ↗
          </a>
        </p>
      )}
      {wallet && trader && !trader.exists && (
        <p className="fine">
          Phoenix is gated: open an account and deposit USDC at{" "}
          <a href="https://app.phoenix.trade" target="_blank" rel="noreferrer">
            phoenix.trade ↗
          </a>
          , then come back.
        </p>
      )}
    </section>
  );
}

function Row({ k, v, tone = "", strong = false }: { k: string; v: string; tone?: string; strong?: boolean }) {
  return (
    <div className={`row ${strong ? "strong" : ""}`}>
      <span>{k}</span>
      <b className={`mono ${tone}`}>{v}</b>
    </div>
  );
}

function GuardCard({ rules }: { rules: MintRules | null }) {
  const items = rules
    ? [
        { ok: rules.feeBps <= 150, k: "Transfer fee", v: `${rules.feeBps / 100}%` },
        { ok: !rules.paused, k: "Transfers", v: rules.paused ? "paused" : "open" },
        { ok: !rules.nextMultiplier, k: "Unit multiplier", v: `×${num(rules.multiplier, rules.multiplier % 1 ? 4 : 0)}${rules.nextMultiplier ? ` → ×${rules.nextMultiplier.value} on ${date(rules.nextMultiplier.at)}` : ""}` },
      ]
    : [];
  return (
    <section className="panel guardcard">
      <div className="panel-head">
        <b>Guard · read from the mint now</b>
        <span className="chip">Token-2022</span>
      </div>
      {!rules && <p className="faint">Reading the mint…</p>}
      {items.map((i) => (
        <div className="g-row" key={i.k}>
          <span className={`g-dot ${i.ok ? "ok" : "warn"}`} />
          <span>{i.k}</span>
          <b className="mono">{i.v}</b>
        </div>
      ))}
      <p className="fine">The program re-reads these inside your transaction. If they changed or break your limits, nothing executes.</p>
    </section>
  );
}

/* ---------- CoinGecko panels ---------- */

function Perps({ d, m }: { d: MarketData; m: GapMarket }) {
  return (
    <section className="panel perps">
      <div className="panel-head">
        <b>Where you can short {m.listedSymbol}</b>
        <CG what="/derivatives" />
      </div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Venue</th>
            <th>Price</th>
            <th>Funding</th>
            <th>Open interest</th>
            <th>24h volume</th>
          </tr>
        </thead>
        <tbody>
          {d.perps.length === 0 && (
            <tr>
              <td colSpan={5} className="faint">
                Loading perps from CoinGecko…
              </td>
            </tr>
          )}
          {d.perps.slice(0, 8).map((p) => (
            <tr key={p.venue + p.symbol} className={p.venue === "Phoenix" ? "hl" : ""}>
              <td>
                {p.venue} {p.venue === "Phoenix" && <span className="chip tiny">used by Unlock</span>}
                <div className="faint mono sm">{p.symbol}</div>
              </td>
              <td className="mono">{usd(p.price)}</td>
              <td className={`mono ${p.funding >= 0 ? "pos" : "neg"}`}>{p.funding ? `${p.funding.toFixed(4)}%` : "0"}</td>
              <td className="mono">{p.oi ? usdShort(p.oi) : "—"}</td>
              <td className="mono">{p.volume ? usdShort(p.volume) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fine">Positive funding means shorts get paid. Unlock trades on Phoenix because its short can sit in the same Solana transaction as the buy.</p>
    </section>
  );
}

function Liquidity({ d }: { d: MarketData }) {
  const total = d.pools.reduce((s: number, p: any) => s + p.reserve, 0);
  return (
    <section className="panel liq">
      <div className="panel-head">
        <b>Where the token trades</b>
        <CG what="pools · tickers · holders" />
      </div>
      <div className="liq-top">
        <div>
          <span>Pool depth</span>
          <b className="mono">{total ? usdShort(total) : "—"}</b>
        </div>
        <div>
          <span>24h volume</span>
          <b className="mono">{d.live?.preVol ? usdShort(d.live.preVol) : "—"}</b>
        </div>
        <div>
          <span>Wallets holding it (most are dust)</span>
          <b className="mono">{d.info?.holders ? d.info.holders.toLocaleString() : "—"}</b>
        </div>
      </div>
      <div className="pools">
        {d.pools.slice(0, 5).map((p: any) => (
          <a className="pool" key={p.address} href={`https://www.geckoterminal.com/solana/pools/${p.address}`} target="_blank" rel="noreferrer">
            <span>{p.name}</span>
            <span className="faint">{p.dex.replace(/[-_]/g, " ")}</span>
            <div className="meter">
              <i style={{ width: `${total ? (p.reserve / total) * 100 : 0}%` }} />
            </div>
            <span className="mono">{usdShort(p.reserve)}</span>
          </a>
        ))}
      </div>
      <p className="fine">Most of those wallets hold dust. Bigger locks move the price: the review step quotes the exact route and impact.</p>
    </section>
  );
}

/* ---------- your side ---------- */

function Positions({ m, wallet, pre, listed, rules }: { m: GapMarket; wallet: Connected | null; pre: number; listed: number; rules: MintRules | null }) {
  const [locks, setLocks] = useState<LockAccount[] | null>(null);
  const [busy, setBusy] = useState<string>("");
  const load = useCallback(() => {
    if (wallet) fetchLocks(conn, wallet.publicKey).then(setLocks).catch(() => setLocks([]));
  }, [wallet?.publicKey.toBase58()]);
  useEffect(() => {
    load();
    addEventListener("unlock:refresh", load);
    return () => removeEventListener("unlock:refresh", load);
  }, [load]);

  const unwind = async (l: LockAccount) => {
    if (!wallet) return;
    try {
      setBusy(l.address.toBase58());
      const plan = await buildUnwind({ conn, rpcUrl: RPC_URL, user: wallet.publicKey, m, lock: l, preRawToSell: l.preRaw, ownAlts: await loadTable(conn) });
      if (IS_FORK) await syncFork(conn, plan.tx, [...(await forkKeep(wallet.publicKey, m)), l.address]);
      const sig = await sendAndConfirm(await wallet.sign(plan.tx));
      alertLike(`Unwound: ${sig}`);
      load();
    } catch (e: any) {
      alertLike(e.message);
    } finally {
      setBusy("");
    }
  };

  const [paper, setPaper] = useState<PaperLock[]>(paperLocks);
  useEffect(() => {
    const f = () => setPaper(paperLocks());
    addEventListener("unlock:refresh", f);
    return () => removeEventListener("unlock:refresh", f);
  }, []);
  const onPaper = paper.filter((l) => l.market === m.key);
  const close = async (l: PaperLock) => {
    try {
      setBusy(String(l.id));
      savePaper(await closePaper(l, m, listed));
      setPaper(paperLocks());
    } catch (e: any) {
      alertLike(e.message);
    } finally {
      setBusy("");
    }
  };

  const mine = (locks ?? []).filter((l) => l.market.equals?.(marketPda(m.preMint)) ?? true);
  return (
    <section className="panel positions">
      <div className="panel-head">
        <b>Your locks</b>
        <span className="faint">{onPaper.length && !mine.length ? "paper locks, saved in this browser" : "receipts written by the program"}</span>
      </div>
      {!wallet && onPaper.length === 0 && <p className="faint">No locks yet. Open one on paper, or connect a wallet to see yours.</p>}
      {wallet && locks && mine.length + onPaper.length === 0 && <p className="faint">No locks on {m.company} yet.</p>}
      {mine.length + onPaper.length > 0 && (
        <table className="tbl">
          <thead>
            <tr>
              <th>Opened</th>
              <th>Size</th>
              <th>Gap locked</th>
              <th>Token now</th>
              <th>Short P&L</th>
              <th>Net</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {mine.map((l) => {
              const tokenNow = (l.shares / m.ratio) * pre * (1 - (rules?.feeBps ?? 100) / 10_000);
              const shortPnl = l.closedAt ? l.hedgePnl : l.shares * (l.refPx - listed);
              const net = l.closedAt ? l.proceedsUsdc + l.hedgePnl - l.costUsdc : tokenNow + shortPnl - l.costUsdc;
              return (
                <tr key={l.address.toBase58()}>
                  <td>
                    {date(l.openedAt)}
                    <div className="faint mono sm">
                      <a href={addrLink(l.address.toBase58())} target="_blank" rel="noreferrer">
                        {short(l.address.toBase58())} ↗
                      </a>
                    </div>
                  </td>
                  <td className="mono">
                    {usd(l.costUsdc)}
                    <div className="faint sm">{num(l.shares, 3)} {m.listedSymbol}</div>
                  </td>
                  <td className="mono pos">{pct(l.gapBps / 10_000, 2)}</td>
                  <td className="mono">{l.closedAt ? "—" : usd(tokenNow)}</td>
                  <td className={`mono ${shortPnl >= 0 ? "pos" : "neg"}`}>{usd(shortPnl)}</td>
                  <td className={`mono ${net >= 0 ? "pos" : "neg"}`}>{usd(net)}</td>
                  <td>
                    {l.closedAt ? (
                      <span className="chip">closed</span>
                    ) : (
                      <button className="btn btn-sm btn-ghost" disabled={!!busy} onClick={() => unwind(l)}>
                        {busy === l.address.toBase58() ? "Unwinding…" : "Unwind"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {onPaper.map((l) => {
              const tokenNow = l.tokens * pre * (1 - (rules?.feeBps ?? 100) / 10_000);
              const shortPnl = l.closedAt ? l.shortPnl! : l.short * (l.entry - listed);
              const net = (l.closedAt ? l.proceeds! : tokenNow) + shortPnl - l.usdc;
              return (
                <tr key={l.id}>
                  <td>
                    {date(l.openedAt)} <span className="chip tiny">paper</span>
                  </td>
                  <td className="mono">
                    {usd(l.usdc)}
                    <div className="faint sm">{num(l.short, 3)} {m.listedSymbol}</div>
                  </td>
                  <td className="mono pos">{pct(l.gap, 2)}</td>
                  <td className="mono">{usd(l.closedAt ? l.proceeds! : tokenNow)}</td>
                  <td className={`mono ${shortPnl >= 0 ? "pos" : "neg"}`}>{usd(shortPnl)}</td>
                  <td className={`mono ${net >= 0 ? "pos" : "neg"}`}>{usd(net)}</td>
                  <td>
                    {l.closedAt ? (
                      <span className="chip">closed</span>
                    ) : (
                      <button className="btn btn-sm btn-ghost" disabled={!!busy} onClick={() => close(l)}>
                        {busy === String(l.id) ? "Closing…" : "Close"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="fine">
        Before unlock, "Net" is what you'd get unwinding now at mid prices. After {date(m.unlock)}, convert the token through {m.issuer} and close the short.
      </p>
    </section>
  );
}

/** Accounts the fork must keep (your balances, positions and receipts); everything else is re-pulled from mainnet. */
async function forkKeep(user: PublicKey, m: GapMarket) {
  const trader = await readTrader(conn, user).catch(() => null);
  return [user, PROGRAM_ID, marketPda(m.preMint), ata(user, USDC, TOKEN), ata(user, m.preMint, TOKEN_2022), ...(trader ? [trader.address] : [])];
}

function alertLike(msg: string) {
  window.dispatchEvent(new CustomEvent("unlock:toast", { detail: msg }));
  console.warn(msg);
}

function Holdings({ m, wallet, pre }: { m: GapMarket; wallet: Connected | null; pre: number }) {
  const [rows, setRows] = useState<{ symbol: string; ui: number; value: number; m: GapMarket }[] | null>(null);
  useEffect(() => {
    setRows(null);
    if (!wallet) return;
    walletBalances(wallet.publicKey.toBase58())
      .then((b) => {
        const out = [] as { symbol: string; ui: number; value: number; m: GapMarket }[];
        for (const x of MARKETS) {
          const hit = b.find((r) => r.address === x.preMint);
          // CoinGecko reports these in raw units; the USD value is right, so derive the token count from it
          if (hit && Number(hit.value_usd) > 0.01) out.push({ symbol: x.preSymbol, value: Number(hit.value_usd), ui: 0, m: x });
        }
        setRows(out);
      })
      .catch(() => setRows([]));
  }, [wallet?.publicKey.toBase58()]);
  if (!wallet) return null;
  return (
    <section className="panel holdings">
      <div className="panel-head">
        <b>Pre-IPO tokens you already hold</b>
        <CG what="/onchain/wallets/{a}/balances" />
      </div>
      {rows === null && <p className="faint">Asking CoinGecko…</p>}
      {rows && rows.length === 0 && <p className="faint">None found in this wallet.</p>}
      {rows?.map((r) => (
        <div className="hold" key={r.symbol}>
          <span>
            <i style={{ background: r.m.color }} /> {r.m.company}
          </span>
          <b className="mono">{usd(r.value)}</b>
          <span className="faint">unhedged: a 30% drop in {r.m.listedSymbol} costs you {usd(r.value * 0.3)}</span>
          {r.m.key !== m.key && (
            <button className="btn btn-sm btn-ghost" onClick={() => navigate(`/app/${r.m.key}`)}>
              Open {r.m.company}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

function Sources() {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 3000);
    return () => clearInterval(t);
  }, []);
  const list = [...calls.entries()].sort((a, b) => b[1] - a[1]);
  return (
    <section className="panel sources">
      <div className="panel-head">
        <b>
          <img src={CG_LOGO} alt="" className="cg-big" /> Powered by CoinGecko
        </b>
        <span className="faint">endpoints this page called</span>
      </div>
      <div className="src-list">
        {list.map(([p, t]) => (
          <div key={p} className="src">
            <code>{p}</code>
            <span className="faint mono">{Math.max(0, Math.round((Date.now() - t) / 1000))}s ago</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Toast() {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let t: any;
    const f = (e: Event) => {
      setMsg(String((e as CustomEvent).detail));
      clearTimeout(t);
      t = setTimeout(() => setMsg(""), 7000);
    };
    addEventListener("unlock:toast", f);
    return () => removeEventListener("unlock:toast", f);
  }, []);
  return msg ? <div className="toast" onClick={() => setMsg("")}>{msg.length > 140 ? msg.slice(0, 140) + "…" : msg}</div> : null;
}
