import { useEffect, useMemo, useState } from "react";
import type { GapMarket } from "../chain/markets";
import { conn, RPC_URL, sendAndConfirm } from "../chain/conn";
import { buildLock, type LockPlan, type MintRules } from "../chain/unlock";
import type { MarketData } from "../lib/useMarket";
import { PERP_TAKER_FEE, biggestClimb, lockedReturn, shortSafety, type gapModel } from "../lib/model";
import { planPaper, savePaper, type PaperLock, type PaperPlan } from "../chain/paper";
import { usd, pct, signed, num, date, txLink } from "../lib/format";
import { IS_FORK, syncFork } from "../chain/fork";
import { loadTable } from "../chain/table";
import { forkKeep } from "./forkKeep";
import { refresh, type Account } from "./useAccount";
import type { Connected } from "./wallet";

type Phase = { kind: "idle" } | { kind: "paper"; plan: PaperPlan } | { kind: "paper-done"; lock: PaperLock } | { kind: "busy"; msg: string } | { kind: "plan"; plan: LockPlan; sim: { ok: boolean; err?: string; cu?: number }; at: number } | { kind: "done"; sig: string; plan: LockPlan } | { kind: "error"; msg: string; sig?: string };

type Props = {
  m: GapMarket;
  d: MarketData;
  g: ReturnType<typeof gapModel> | null;
  pre: number;
  mark: number;
  fundingNow: number;
  rules: MintRules | null;
  wallet: Connected | null;
  account: Account;
  live: { program: boolean; market: boolean } | null;
  amount: number;
  setAmount: (v: number) => void;
  cover: number; // collateral, as % of the short
  setCover: (v: number) => void;
  paper: boolean;
  onConnect: () => void;
};

export function Ticket({ m, d, g, pre, mark, fundingNow, rules, wallet, account, live, amount, setAmount, cover, setCover, paper, onConnect }: Props) {
  const [minGap, setMinGap] = useState(20);
  const [maxFee, setMaxFee] = useState(1.5);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  useEffect(() => setPhase({ kind: "idle" }), [m.key, amount, minGap, maxFee, cover, wallet?.publicKey.toBase58()]);
  useEffect(() => setMinGap(m.key === "spacex" ? 10 : 20), [m.key]);

  const funding = d.phoenix?.fundingApr ?? 0;
  const net = g ? lockedReturn(g, funding) : 0;
  const trader = account.trader;
  const shares = g && pre ? (amount / pre) * (1 - (rules?.feeBps ?? 100) / 10_000) * m.ratio : 0;
  const margin = shares * mark * (cover / 100);
  const ready = live?.program && live?.market;
  const safety = shortSafety({ entry: mark, collateralPct: cover / 100, maxLeverage: m.maxLeverage });
  const climb = useMemo(() => biggestClimb(d.history), [d.history]);

  let block = "";
  if (amount < 5) block = "Enter at least $5";
  else if (!paper && live && !ready) block = "Program not live on mainnet yet";
  else if (!paper && account.loaded && account.usdc < amount) block = `You have ${usd(account.usdc)} USDC`;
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
      setPhase({ kind: "done", sig, plan: p.plan });
      refresh();
    } catch (e: any) {
      setPhase({ kind: "error", msg: e.err ? "The price moved before this landed, so both legs were reverted. Only the network fee was spent." : e.message, sig: e.sig });
    }
  };

  const busy = phase.kind === "busy";
  const presets = [50, 100, 500, 1000];
  const reviewing = phase.kind === "paper" || phase.kind === "plan";
  // Before review this is worked out from mid prices. Once there's a real quote for this size, use what it fills at.
  const fill = phase.kind === "paper" ? { tokens: phase.plan.lock.tokens, px: phase.plan.lock.entry } : phase.kind === "plan" ? { tokens: phase.plan.expectedUi, px: phase.plan.refPx } : null;
  const worth = fill ? fill.tokens * m.ratio * fill.px : 0;
  const made = fill && g ? worth * (1 - (rules?.feeBps ?? 100) / 10_000 - 2 * PERP_TAKER_FEE + funding * g.years) - amount : amount * net;
  const canReal = !!wallet && !paper;

  if (phase.kind === "done" || phase.kind === "paper-done") {
    const r =
      phase.kind === "done"
        ? { paid: phase.plan.usdcIn, got: phase.plan.expectedUi, short: phase.plan.shortUnits, px: phase.plan.refPx, gap: phase.plan.gapBps / 10_000 }
        : { paid: phase.lock.usdc, got: phase.lock.tokens, short: phase.lock.short, px: phase.lock.entry, gap: phase.lock.gap };
    return (
      <section className="ticket" aria-label="Lock receipt">
        <div className="stub" role="status">
          <div className="stub-head">
            <h2>{phase.kind === "done" ? "Locked." : "Locked on paper."}</h2>
            <span>{date(Date.now() / 1000)}</span>
          </div>
          <dl>
            <div>
              <dt>Paid</dt>
              <dd>{usd(r.paid)}</dd>
            </div>
            <div>
              <dt>Bought</dt>
              <dd>
                {num(r.got, 4)} {m.preSymbol}
              </dd>
            </div>
            <div>
              <dt>Shorted</dt>
              <dd>
                {num(r.short, m.baseLotDecimals)} {m.listedSymbol} at {usd(r.px)}
              </dd>
            </div>
          </dl>
          <div className="stub-total">
            <span>Gap locked</span>
            <b>{pct(r.gap, 2)}</b>
          </div>
        </div>
        <p className="note">
          {phase.kind === "done" ? (
            <>
              The program wrote this receipt onchain.{" "}
              <a href={txLink(phase.sig)} target="_blank" rel="noreferrer">
                View transaction
              </a>
            </>
          ) : (
            "No money moved. It's saved in this browser and marked to live prices."
          )}
        </p>
        <button className="go" onClick={() => setPhase({ kind: "idle" })}>
          Open another
        </button>
      </section>
    );
  }

  return (
    <section className="ticket" aria-label="Lock the gap" data-review={reviewing || undefined}>
      <div className="t-head">
        <h2>{reviewing ? "Check and lock" : "Lock the gap"}</h2>
        <span>{paper ? "On paper, live prices" : IS_FORK ? "On the fork" : "One transaction"}</span>
      </div>

      <label className="pay">
        <span className="pay-top">
          You pay
          {canReal && account.loaded && (
            <button type="button" onClick={() => setAmount(Math.floor(account.usdc * 100) / 100)}>
              {usd(account.usdc)} available
            </button>
          )}
        </span>
        <span className="pay-in">
          <input type="number" inputMode="decimal" min={5} step={10} value={amount || ""} placeholder="0" onChange={(e) => setAmount(Math.max(0, Number(e.target.value)))} aria-label="Amount in USDC" />
          USDC
        </span>
      </label>
      <div className="presets">
        {presets.map((v) => (
          <button key={v} aria-pressed={amount === v} onClick={() => setAmount(v)}>
            ${v.toLocaleString("en-US")}
          </button>
        ))}
      </div>

      <div className="gates">
        <div>
          <b>Buy</b>
          <strong className="mono">{shares ? num(shares / m.ratio, 4) : "…"}</strong>
          <span>
            {m.preSymbol}
            <br />
            Jupiter, {pre ? usd(pre) : "…"}
          </span>
        </div>
        <div>
          <b>Short</b>
          <strong className="mono">{shares ? num(shares, m.baseLotDecimals) : "…"}</strong>
          <span>
            {m.listedSymbol}
            <br />
            Phoenix, {mark ? usd(mark) : "…"}
          </span>
        </div>
      </div>

      <div className="slide">
        <label>
          <span>
            Collateral behind the short <b className="mono">{usd(margin, 0)}</b>
          </span>
          <input type="range" min={10} max={150} step={5} value={cover} onChange={(e) => setCover(Number(e.target.value))} aria-valuetext={`${cover}% of the short, ${usd(margin, 0)}`} />
        </label>
        <p className={safety.rise < climb ? "warn" : ""}>
          Liquidated if {m.listedSymbol} rises {pct(safety.rise, 0)} to {usd(safety.price, 0)}. {safety.rise < climb ? `It has climbed ${pct(climb, 0)} in 30 days before, so add more.` : `Its biggest 30-day climb so far is ${pct(climb, 0)}.`}
        </p>
      </div>

      <dl className="sums">
        <div>
          <dt>Gap now</dt>
          <dd>{g ? pct(g.gap, 2) : "…"}</dd>
        </div>
        <div>
          <dt>Issuer fee, in and out</dt>
          <dd>{rules ? `${rules.feeBps / 100}% + ${rules.feeBps / 100}%` : "…"}</dd>
        </div>
        <div>
          <dt>Funding to unlock, at the 7-day average</dt>
          <dd className={Math.abs(funding) < 0.001 ? "" : funding < 0 ? "neg" : "pos"}>{!g ? "…" : Math.abs(funding) < 0.001 ? "about 0%" : signed(funding * g.years, 1)}</dd>
        </div>
        {g && fundingNow < -0.05 && (
          <p className="warn">
            Right now the short pays {pct(-fundingNow, 0)} a year. If that held until unlock it would cost {pct(-fundingNow * g.years, 0)}.
          </p>
        )}
        <div className="total">
          <dt>
            {fill ? "At this quote, you'd make by" : "You'd make by"} {date(m.unlock).replace(/,.*/, "")}
            <small>{g && margin ? `${signed(made / (amount + margin))} on ${usd(amount + margin, 0)} with collateral` : ""}</small>
          </dt>
          <dd className={made >= 0 ? "pos" : "neg"}>
            {g ? usd(made) : "…"}
            <small>{g && amount ? signed(made / amount) : ""}</small>
          </dd>
        </div>
      </dl>

      <details className="limits">
        <summary>
          Safety limits <span>gap over {minGap}%, fee under {maxFee}%</span>
        </summary>
        <label>
          <span>
            Cancel if the gap is under <b className="mono">{minGap}%</b>
          </span>
          <input type="range" min={0} max={45} step={1} value={minGap} onChange={(e) => setMinGap(Number(e.target.value))} />
        </label>
        <label>
          <span>
            Cancel if the issuer's fee is over <b className="mono">{maxFee}%</b>
          </span>
          <input type="range" min={0} max={5} step={0.25} value={maxFee} onChange={(e) => setMaxFee(Number(e.target.value))} />
        </label>
        <Rules rules={rules} maxFee={maxFee} />
      </details>

      {phase.kind === "paper" && (
        <div className="review">
          {phase.plan.checks.map((c) => (
            <Check key={c.label} ok={c.ok} k={c.label} v={c.value} />
          ))}
          <Check ok k="Route" v={phase.plan.lock.route} />
          <button
            className="go"
            disabled={!phase.plan.ok}
            onClick={() => {
              savePaper(phase.plan.lock);
              setPhase({ kind: "paper-done", lock: phase.plan.lock });
              refresh();
            }}
          >
            {phase.plan.ok ? "Lock it on paper" : "A check failed, nothing opened"}
          </button>
        </div>
      )}
      {phase.kind === "plan" && (
        <div className="review">
          <Check ok={phase.sim.ok} k="Both sides, simulated" v={phase.sim.ok ? "passes" : phase.sim.err ?? "fails"} />
          <Check ok={phase.plan.gapBps / 100 >= minGap} k="Gap at this size" v={pct(phase.plan.gapBps / 10_000, 2)} />
          <Check ok={phase.plan.priceImpactPct < 2} k="Price impact" v={`${num(phase.plan.priceImpactPct, 2)}%`} />
          <Check ok k="Route" v={phase.plan.route} />
          <Check ok k="Size" v={`${phase.plan.bytes} of 1,232 bytes`} />
          <button className="go" disabled={!phase.sim.ok} onClick={() => send(phase)}>
            Sign and lock
          </button>
        </div>
      )}
      {phase.kind !== "paper" &&
        phase.kind !== "plan" &&
        (IS_FORK && !wallet ? (
          <button className="go" onClick={onConnect}>
            Connect to lock
          </button>
        ) : (
          <button className="go" disabled={!!block || busy || (paper && !rules)} onClick={review} aria-live="polite">
            {busy ? phase.msg : block || (paper && !rules ? "Reading the issuer's rules…" : paper ? "Check it on paper" : `Review ${usd(amount, 0)} lock`)}
          </button>
        ))}
      {reviewing && (
        <button className="back" onClick={() => setPhase({ kind: "idle" })}>
          Change something
        </button>
      )}
      {phase.kind === "error" && (
        <p className="note neg" role="alert">
          {phase.msg}{" "}
          {phase.sig && (
            <a href={txLink(phase.sig)} target="_blank" rel="noreferrer">
              View transaction
            </a>
          )}
        </p>
      )}
      {paper && phase.kind === "idle" && (
        <p className="note">
          Uses a live Jupiter quote and tests the short on Phoenix. Nothing is signed.{" "}
          {!wallet && (
            <button className="textlink" onClick={onConnect}>
              Connect a wallet
            </button>
          )}
        </p>
      )}
      {wallet && trader && !paper && (
        <p className="note">
          {trader.exists ? `${usd(trader.collateral)} collateral on Phoenix. ` : "Phoenix is gated. Open an account there and deposit USDC first. "}
          <a href="https://app.phoenix.trade" target="_blank" rel="noreferrer">
            {trader.exists ? "Manage it" : "Go to Phoenix"}
          </a>
        </p>
      )}
    </section>
  );
}

function Check({ ok, k, v }: { ok: boolean; k: string; v: string }) {
  return (
    <div className="check" data-ok={ok || undefined}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-label={ok ? "Pass" : "Fail"}>
        <path d={ok ? "M3 8.5l3.2 3.2L13 5" : "M4 4l8 8M12 4l-8 8"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>{k}</span>
      <b className="mono">{v}</b>
    </div>
  );
}

/** The issuer's rules, read from the mint. The program reads them again inside the transaction. */
function Rules({ rules, maxFee }: { rules: MintRules | null; maxFee: number }) {
  if (!rules) return <p className="note">Reading the mint…</p>;
  return (
    <div className="rules">
      <Check ok={rules.feeBps <= maxFee * 100} k="Issuer's transfer fee" v={`${rules.feeBps / 100}%`} />
      <Check ok={!rules.paused} k="Transfers" v={rules.paused ? "paused" : "open"} />
      <Check ok={!rules.nextMultiplier} k="Units per token" v={`×${num(rules.multiplier, rules.multiplier % 1 ? 4 : 0)}${rules.nextMultiplier ? `, ×${rules.nextMultiplier.value} on ${date(rules.nextMultiplier.at)}` : ""}`} />
      <p className="note">The program reads these again inside your transaction. If one breaks your limits, nothing happens.</p>
    </div>
  );
}
