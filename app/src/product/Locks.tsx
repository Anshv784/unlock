import { useEffect, useState } from "react";
import type { GapMarket } from "../chain/markets";
import { conn, RPC_URL, sendAndConfirm } from "../chain/conn";
import { buildUnwind, type LockAccount, type MintRules } from "../chain/unlock";
import { closePaper, savePaper, type PaperLock } from "../chain/paper";
import { IS_FORK, syncFork } from "../chain/fork";
import { loadTable } from "../chain/table";
import { PERP_TAKER_FEE, shortSafety } from "../lib/model";
import { walletBalances } from "../lib/cg";
import { addrLink, date, num, pct, usd } from "../lib/format";
import { forkKeep } from "./forkKeep";
import { refresh, toast, type Account } from "./useAccount";
import type { Connected } from "./wallet";

/** Onchain and paper locks, in one shape. */
type View = { key: string; paper?: PaperLock; chain?: LockAccount; opened: number; closed: number; paid: number; tokens: number; short: number; entry: number; gap: number; liq: number; tokenNow: number; shortPnl: number; net: number; atUnlock: number };
type Ask = { key: string; busy?: string; out?: number; pnl?: number; at?: number; paper?: PaperLock; plan?: Awaited<ReturnType<typeof buildUnwind>>; err?: string };

export function Locks({ m, wallet, account, paper, pre, listed, rules }: { m: GapMarket; wallet: Connected | null; account: Account; paper: PaperLock[]; pre: number; listed: number; rules: MintRules | null }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const keep = 1 - (rules?.feeBps ?? 100) / 10_000;
  const openChain = account.locks.filter((l) => !l.closedAt);
  const shorts = [...(account.trader?.positions.values() ?? [])].filter((v) => v !== 0n).length;

  const views: View[] = [
    ...account.locks.map((l): View => {
      const tokens = l.shares / m.ratio;
      const tokenNow = l.closedAt ? l.proceedsUsdc : tokens * pre * keep;
      const shortPnl = l.closedAt ? l.hedgePnl : l.shares * (l.refPx - listed);
      // Phoenix margin is shared, so a liquidation price only means something while this is the only short on it
      const alone = openChain.length === 1 && shorts === 1;
      const liq = !l.closedAt && alone ? shortSafety({ entry: listed, collateralPct: account.trader!.collateral / (l.shares * listed || 1), maxLeverage: m.maxLeverage }).price : 0;
      return { key: l.address.toBase58(), chain: l, opened: l.openedAt, closed: l.closedAt, paid: l.costUsdc, tokens, short: l.shares, entry: l.refPx, gap: l.gapBps / 10_000, liq, tokenNow, shortPnl, net: tokenNow + shortPnl - l.costUsdc, atUnlock: tokens * m.ratio * l.refPx * keep - l.costUsdc };
    }),
    ...paper.map((l): View => {
      const tokenNow = l.closedAt ? l.proceeds! : l.tokens * pre * keep;
      const shortPnl = l.closedAt ? l.shortPnl! : l.short * (l.entry - listed);
      const liq = shortSafety({ entry: l.entry, collateralPct: l.collateral / (l.short * l.entry), maxLeverage: m.maxLeverage }).price;
      return { key: String(l.id), paper: l, opened: l.openedAt, closed: l.closedAt ?? 0, paid: l.usdc, tokens: l.tokens, short: l.short, entry: l.entry, gap: l.gap, liq, tokenNow, shortPnl, net: tokenNow + shortPnl - l.usdc, atUnlock: l.tokens * m.ratio * l.entry * keep - l.usdc };
    }),
  ].sort((a, b) => Number(!!a.closed) - Number(!!b.closed) || b.opened - a.opened);

  const quote = async (v: View): Promise<Ask> => {
    if (v.paper) {
      const p = await closePaper(v.paper, m, listed);
      return { key: v.key, at: Date.now(), paper: p, out: p.proceeds!, pnl: p.shortPnl! };
    }
    const l = v.chain!;
    const plan = await buildUnwind({ conn, rpcUrl: RPC_URL, user: wallet!.publicKey, m, lock: l, preRawToSell: l.preRaw, ownAlts: await loadTable(conn) });
    return { key: v.key, at: Date.now(), plan, out: plan.usdcOut, pnl: l.shares * (l.refPx - plan.coverPx) - l.shares * plan.coverPx * PERP_TAKER_FEE };
  };
  const start = async (v: View) => {
    setAsk({ key: v.key, busy: "Getting a live price to sell and cover…" });
    try {
      setAsk(await quote(v));
    } catch (e: any) {
      setAsk({ key: v.key, err: e.message });
    }
  };
  const confirm = async (v: View, a: Ask) => {
    try {
      // don't act on an old quote
      const q = Date.now() - a.at! > 15_000 ? (setAsk({ ...a, busy: "Refreshing the price…" }), await quote(v)) : a;
      if (q.paper) {
        savePaper(q.paper);
      } else {
        if (IS_FORK) {
          setAsk({ ...q, busy: "Syncing the fork with mainnet…" });
          await syncFork(conn, q.plan!.tx, [...(await forkKeep(wallet!.publicKey, m)), v.chain!.address]);
        }
        setAsk({ ...q, busy: "Waiting for your wallet…" });
        const signed = await wallet!.sign(q.plan!.tx);
        setAsk({ ...q, busy: "Confirming on Solana…" });
        await sendAndConfirm(signed);
      }
      setAsk(null);
      refresh();
      toast(v.paper ? "Paper lock closed at live prices." : "Unwound. Both sides closed in one transaction.");
    } catch (e: any) {
      setAsk({ key: v.key, err: e.err ? "The price moved before this landed, so nothing changed. Try again." : e.message });
    }
  };

  const live = views.filter((v) => !v.closed);
  const total = live.reduce((s, v) => s + v.net, 0), put = live.reduce((s, v) => s + v.paid, 0);

  return (
    <div className="locks">
      {live.length > 1 && (
        <p className="locks-sum">
          {live.length} open, {usd(put)} in. Closing them all now would leave you <b className={total >= 0 ? "pos" : "neg"}>{`${total >= 0 ? "+" : "−"}${usd(Math.abs(total))}`}</b>.
        </p>
      )}
      {views.length === 0 && (
        <div className="none">
          <b>No locks on {m.company} yet.</b>
          <span>{wallet ? "Set an amount and lock it. It will show up here, priced live." : "Try one on paper. It costs nothing and is priced live here."}</span>
        </div>
      )}
      {views.map((v) => {
        const a = ask?.key === v.key ? ask : null;
        const through = Math.min(1, Math.max(0, (Date.now() / 1000 - v.opened) / (m.unlock - v.opened)));
        const left = Math.max(0, Math.ceil((m.unlock - Date.now() / 1000) / 86_400));
        const sunk = !v.closed && v.liq > 0 && listed >= v.liq;
        return (
          <article className="lock" key={v.key} data-closed={!!v.closed || undefined}>
            <div className="lock-a">
              <b>{usd(v.paid)}</b>
              <span>
                {v.paper ? "Paper, " : ""}
                {date(v.opened)}
                {v.chain && (
                  <>
                    {" "}
                    <a href={addrLink(v.key)} target="_blank" rel="noreferrer">
                      receipt
                    </a>
                  </>
                )}
              </span>
            </div>
            <dl>
              <div>
                <dt>Gap locked</dt>
                <dd className="warm">{pct(v.gap, 1)}</dd>
              </div>
              <div>
                <dt>{v.closed ? "Token sold for" : "Token now"}</dt>
                <dd>{usd(v.tokenNow)}</dd>
              </div>
              <div>
                <dt>Short</dt>
                <dd className={v.shortPnl >= 0 ? "pos" : "neg"}>{usd(v.shortPnl)}</dd>
              </div>
              <div>
                <dt>{v.closed ? "Result" : "If closed now"}</dt>
                <dd className={v.net >= 0 ? "pos" : "neg"}>{usd(v.net)}</dd>
              </div>
              {!v.closed && (
                <div>
                  <dt>At unlock</dt>
                  <dd className="pos">~{usd(v.atUnlock)}</dd>
                </div>
              )}
            </dl>
            {v.closed ? (
              <span className="lock-done">Closed {date(v.closed)}</span>
            ) : (
              <button className="soft" disabled={!!ask?.busy} onClick={() => (a && !a.err ? setAsk(null) : start(v))}>
                {a?.busy ? "Working…" : a && !a.err ? "Keep it" : "Unwind"}
              </button>
            )}
            {!v.closed && (
              <div className="lock-way">
                <i style={{ width: `${through * 100}%` }} />
                <span>{left} days to unlock</span>
                {sunk ? <span className="neg">This short would have been liquidated</span> : v.liq > 0 ? <span>Liquidated above {usd(v.liq, 0)}, {pct(v.liq / listed - 1, 0)} away</span> : v.chain && shorts > 1 ? <span>Shares its collateral with your other Phoenix positions</span> : null}
              </div>
            )}
            {a && (
              <div className="lock-ask" role="status">
                {a.busy ? (
                  <p>{a.busy}</p>
                ) : a.err ? (
                  <p className="neg">{a.err}</p>
                ) : (
                  <>
                    <p>
                      Sell {num(v.tokens, 4)} {m.preSymbol} for <b>{usd(a.out!)}</b> and buy back {num(v.short, m.baseLotDecimals)} {m.listedSymbol}, short result <b>{usd(a.pnl!)}</b>. Overall{" "}
                      <b className={a.out! + a.pnl! - v.paid >= 0 ? "pos" : "neg"}>{usd(a.out! + a.pnl! - v.paid)}</b>.
                    </p>
                    <button className="go" onClick={() => confirm(v, a)}>
                      {v.paper ? "Close paper lock" : "Sign and unwind"}
                    </button>
                  </>
                )}
              </div>
            )}
          </article>
        );
      })}
      <Held m={m} wallet={wallet} locked={openChain.length > 0} />
      {views.length > 0 && (
        <p className="note">
          "At unlock" is before funding. After {date(m.unlock)}, convert the token through {m.issuer} and close the short.
        </p>
      )}
    </div>
  );
}

/** Pre-IPO tokens already in the wallet, from CoinGecko. */
function Held({ m, wallet, locked }: { m: GapMarket; wallet: Connected | null; locked: boolean }) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    let dead = false;
    setValue(0);
    if (wallet)
      walletBalances(wallet.publicKey.toBase58())
        // amounts come in raw units for this kind of token; the USD value is right
        .then((b) => !dead && setValue(Number(b.find((r) => r.address === m.preMint)?.value_usd ?? 0)))
        .catch(() => {});
    return () => {
      dead = true;
    };
  }, [wallet?.publicKey.toBase58(), m.key]);
  if (value < 0.01) return null;
  return (
    <p className="note">
      CoinGecko sees {usd(value)} of {m.preSymbol} in this wallet on mainnet.{locked ? "" : ` With no short against it, a 30% drop in ${m.listedSymbol} would cost about ${usd(value * 0.3)}.`}
    </p>
  );
}
