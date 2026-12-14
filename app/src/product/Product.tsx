import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Wordmark } from "../ui/Logo";
import { link } from "../lib/router";
import { MARKETS, marketByKey } from "../chain/markets";
import { conn } from "../chain/conn";
import { marketPda, readMintRules, PROGRAM_ID, type MintRules } from "../chain/unlock";
import { FORK_TRADER, IS_FORK } from "../chain/fork";
import { useMarket } from "../lib/useMarket";
import { useStream } from "../lib/stream";
import { gapModel, lockedReturn, shortSafety } from "../lib/model";
import { addrLink, date, pct, short, signed, usd } from "../lib/format";
import { connect, disconnect, FORK_NAME, forkTrader, lastWallet, onWalletChange, useWallets, type Connected } from "./wallet";
import { useAccount, usePaper, toast, type Account } from "./useAccount";
import { PriceChart } from "./PriceChart";
import { Payoff } from "./Payoff";
import { Ticket } from "./Ticket";
import { Locks } from "./Locks";
import { Pools, Sources, Trades, Venues } from "./MarketInfo";
import "./product.css";

const WalletDialog = lazy(() => import("./WalletDialog").then((x) => ({ default: x.WalletDialog })));
const TABS = ["Your locks", "Trades", "Short venues", "Token pools", "Data"] as const;
type Tab = (typeof TABS)[number];

export default function Product({ path }: { path: string }) {
  const m = marketByKey(path.split("/")[2] || "anthropic");
  const [wallet, setWallet] = useState<Connected | null>(() => (IS_FORK && lastWallet() === FORK_NAME ? forkTrader(FORK_TRADER) : null));
  const [docking, setDocking] = useState(false);
  const [rules, setRules] = useState<MintRules | null>(null);
  const [live, setLive] = useState<{ program: boolean; market: boolean } | null>(null);
  const [amount, setAmount] = useState(IS_FORK ? 40 : 100);
  const [cover, setCover] = useState(75);
  const [tab, setTab] = useState<Tab>("Your locks");
  const d = useMarket(m, rules ? { feeBps: rules.feeBps, multiplier: rules.multiplier } : undefined);
  const s = useStream(m, d.live?.pre ?? 0);
  const account = useAccount(wallet, m);
  const papers = usePaper(m);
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
    // the issuer can change its rules at any time
    const t = setInterval(() => !document.hidden && readMintRules(conn, m.preMint).then((r) => on && setRules(r)).catch(() => {}), 60_000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [m.key]);

  useEffect(() => {
    if (IS_FORK) return; // the fork never touches a real wallet
    const name = lastWallet();
    const w = name && wallets.find((x) => x.name === name);
    if (w && !wallet) connect(w.wallet, true).then(setWallet).catch(() => {});
  }, [wallets.length]);
  useEffect(() => {
    if (!wallet?.wallet) return;
    const w = wallet.wallet;
    return onWalletChange(wallet, () => {
      if (!w.accounts.length) setWallet(null);
      else if (w.accounts[0].address !== wallet.publicKey.toBase58()) connect(w, true).then(setWallet).catch(() => setWallet(null));
    });
  }, [wallet]);

  const pre = s.token || d.live?.pre || d.history.at(-1)?.pre || 0;
  const listed = s.mark || d.phoenix?.mark || d.live?.listed || d.history.at(-1)?.listed || 0;
  const feeBps = rules?.feeBps ?? 100;
  const g = pre && listed ? gapModel({ pre, listed, ratio: m.ratio, unlock: m.unlock, feeBps }) : null;
  const ready = !!live?.program && !!live?.market;
  // Without a wallet, or before the program is on mainnet, the ticket trades on paper.
  const paper = !IS_FORK && (!wallet || (!!live && !ready));
  const net = g ? lockedReturn(g, d.phoenix?.fundingApr ?? 0) : 0;
  const safety = shortSafety({ entry: listed, collateralPct: cover / 100, maxLeverage: m.maxLeverage });
  const margin = pre ? (amount / pre) * (1 - feeBps / 10_000) * m.ratio * listed * (cover / 100) : 0;
  const open = account.locks.filter((l) => !l.closedAt).length + papers.filter((l) => !l.closedAt).length;

  useEffect(() => {
    document.title = g ? `${pct(g.gap)} gap on ${m.company} | Unlock` : "Unlock";
    return () => {
      document.title = "Unlock: lock the pre-IPO gap";
    };
  }, [g ? pct(g.gap) : "", m.key]);

  return (
    <div className="app">
      <header className="top">
        <a href="/" onClick={(e) => link(e, "/")} aria-label="Unlock home">
          <Wordmark />
        </a>
        <nav aria-label="Markets">
          {MARKETS.map((x) => (
            <a key={x.key} href={`/app/${x.key}`} onClick={(e) => link(e, `/app/${x.key}`)} aria-current={x.key === m.key ? "page" : undefined}>
              {x.company}
            </a>
          ))}
        </nav>
        {IS_FORK && <span className="fork">Mainnet fork, no real money</span>}
        <WalletChip wallet={wallet} account={account} onOpen={() => setDocking(true)} onLeave={() => wallet && disconnect(wallet).then(() => setWallet(null))} />
      </header>

      <main className="deck">
        <div className="deck-main">
          <section className="now">
            <div className="now-id">
              <h1>{m.company}</h1>
              <p>
                {m.issuer} token, due to become one {m.listedSymbol} share on {date(m.unlock)}
              </p>
            </div>
            <div className="now-gap">
              <b>{g ? pct(g.gap, 2) : "…"}</b>
              <span>
                <i className="beat" data-up={s.up || undefined} /> {s.up ? "gap, live" : "gap, reconnecting"}
              </span>
            </div>
          </section>
          <dl className="now-row">
            <Fact k={`${m.listedSymbol} share`} v={listed ? usd(listed) : "…"} n={s.dayChange ? `${signed(s.dayChange)} today` : ""} tone={s.dayChange} watch={listed} />
            <Fact k="Token" v={pre ? usd(pre) : "…"} n={d.live ? `${signed(d.live.preChange)} today` : ""} tone={d.live?.preChange} watch={pre} />
            <Fact k="If it converts" v={g ? signed(g.convertReturn) : "…"} n={g ? `in ${Math.round(g.days)} days` : ""} />
            <Fact k="Odds it won't, as priced" v={g ? pct(g.failOdds, 0) : "…"} n="after fees and 4.5% interest" />
          </dl>

          <PriceChart m={m} d={d} s={s} pre={pre} listed={listed} />
        </div>

        <aside className="deck-side">
          <Ticket {...{ m, d, g, pre, rules, wallet, account, live, amount, setAmount, cover, setCover, paper }} mark={listed} fundingNow={s.funding} onConnect={() => setDocking(true)} />
        </aside>

        <div className="deck-more">
          <Payoff m={m} amount={amount} pre={pre} listed={listed} fee={feeBps / 10_000} net={net} liq={safety.price} margin={margin} />
          <section className="log">
            <Tabs tab={tab} setTab={setTab} open={open} />
            <div role="tabpanel" aria-label={tab}>
              {tab === "Your locks" && <Locks m={m} wallet={wallet} account={account} paper={papers} pre={pre} listed={listed} rules={rules} />}
              {tab === "Trades" && <Trades m={m} multiplier={rules?.multiplier ?? 1} />}
              {tab === "Short venues" && <Venues m={m} d={d} s={s} />}
              {tab === "Token pools" && <Pools d={d} />}
              {tab === "Data" && <Sources />}
            </div>
          </section>
        </div>
      </main>
      <footer className="base">
        <span>Prices from CoinGecko, Phoenix and Jupiter</span>
        <a href="/docs" onClick={(e) => link(e, "/docs")}>
          Docs
        </a>
        <span>Not investment advice. Phoenix doesn't serve US persons.</span>
      </footer>

      {docking && (
        <Suspense fallback={null}>
          <WalletDialog onClose={() => setDocking(false)} onConnect={setWallet} />
        </Suspense>
      )}
      <Toast />
    </div>
  );
}

/** A figure that tints for a moment when it moves. */
function Fact({ k, v, n, tone = 0, watch }: { k: string; v: string; n?: string; tone?: number; watch?: number }) {
  const el = useRef<HTMLElement>(null);
  const prev = useRef(v);
  const num = useRef(watch ?? 0);
  useEffect(() => {
    if (watch && num.current && v !== prev.current) el.current?.animate([{ color: watch > num.current ? "#6fe0a6" : "#ff8a80" }, { color: "#fdf5ea" }], { duration: 700, easing: "ease-out" });
    prev.current = v;
    num.current = watch ?? 0;
  }, [v]);
  return (
    <div>
      <dt>{k}</dt>
      <dd ref={el}>{v}</dd>
      {n && <small className={tone > 0 ? "pos" : tone < 0 ? "neg" : ""}>{n}</small>}
    </div>
  );
}

function Tabs({ tab, setTab, open }: { tab: Tab; setTab: (t: Tab) => void; open: number }) {
  return (
    <div
      className="tabs"
      role="tablist"
      onKeyDown={(e) => {
        const k = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!k) return;
        const i = (TABS.indexOf(tab) + k + TABS.length) % TABS.length;
        setTab(TABS[i]);
        (e.currentTarget.children[i] as HTMLElement).focus();
      }}
    >
      {TABS.map((t) => (
        <button key={t} role="tab" aria-selected={t === tab} tabIndex={t === tab ? 0 : -1} onClick={() => setTab(t)}>
          {t}
          {t === "Your locks" && open > 0 && <i>{open}</i>}
        </button>
      ))}
    </div>
  );
}

function WalletChip({ wallet, account, onOpen, onLeave }: { wallet: Connected | null; account: Account; onOpen: () => void; onLeave: () => void }) {
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const out = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    addEventListener("pointerdown", out);
    addEventListener("keydown", esc);
    return () => {
      removeEventListener("pointerdown", out);
      removeEventListener("keydown", esc);
    };
  }, [menu]);
  if (!wallet)
    return (
      <button className="dockbtn" onClick={onOpen}>
        Connect wallet
      </button>
    );
  const address = wallet.publicKey.toBase58();
  return (
    <div className="chipbox" ref={box}>
      <button className="chipbtn" aria-expanded={menu} onClick={() => setMenu(!menu)}>
        <img src={wallet.icon} alt="" />
        <span className="mono">{short(address)}</span>
        {account.loaded && <b className="mono">{usd(account.usdc, 0)}</b>}
      </button>
      {menu && (
        <div className="purse">
          <p>
            <b>{wallet.name}</b>
            <span className="mono">{short(address, 6)}</span>
          </p>
          <dl>
            <div>
              <dt>USDC</dt>
              <dd>{account.loaded ? usd(account.usdc) : "…"}</dd>
            </div>
            <div>
              <dt>SOL for fees</dt>
              <dd>{account.loaded ? account.sol.toFixed(3) : "…"}</dd>
            </div>
            <div>
              <dt>Phoenix collateral</dt>
              <dd>{!account.loaded ? "…" : account.trader?.exists ? usd(account.trader.collateral) : "No account"}</dd>
            </div>
          </dl>
          <button onClick={() => navigator.clipboard.writeText(address).then(() => toast("Address copied."), () => toast("Couldn't copy the address."))}>Copy address</button>
          <a href={addrLink(address)} target="_blank" rel="noreferrer">
            View on Solscan
          </a>
          <button
            onClick={() => {
              setMenu(false);
              onLeave();
            }}
          >
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}

function Toast() {
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let t: any;
    const f = (e: Event) => {
      setMsg(String((e as CustomEvent).detail));
      clearTimeout(t);
      t = setTimeout(() => setMsg(""), 6000);
    };
    addEventListener("unlock:toast", f);
    return () => {
      removeEventListener("unlock:toast", f);
      clearTimeout(t);
    };
  }, []);
  return (
    <div className="toast" role="status" data-on={msg ? true : undefined}>
      {msg.length > 160 ? msg.slice(0, 160) + "…" : msg}
    </div>
  );
}
