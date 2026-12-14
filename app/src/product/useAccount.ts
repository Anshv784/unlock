import { useCallback, useEffect, useRef, useState } from "react";
import { conn } from "../chain/conn";
import { TOKEN, TOKEN_2022, USDC, type GapMarket } from "../chain/markets";
import { readTrader, type TraderState } from "../chain/phoenixRead";
import { ata, fetchLocks, marketPda, type LockAccount } from "../chain/unlock";
import { paperLocks, type PaperLock } from "../chain/paper";
import type { Connected } from "./wallet";

export type Account = { sol: number; usdc: number; preRaw: number; trader: TraderState | null; locks: LockAccount[]; loaded: boolean };
const empty: Account = { sol: 0, usdc: 0, preRaw: 0, trader: null, locks: [], loaded: false };
// an account that doesn't exist holds nothing; any other failure keeps the last known value
const held = (k: Parameters<typeof conn.getTokenAccountBalance>[0]) =>
  conn.getAccountInfo(k).then((a) => (a ? conn.getTokenAccountBalance(k).then((r) => Number(r.value.amount)) : 0));

/** Everything about the connected wallet this page needs, re-read every 8 seconds and after each trade. */
export function useAccount(wallet: Connected | null, m: GapMarket) {
  const [a, setA] = useState<Account>(empty);
  const owner = wallet?.publicKey.toBase58();
  const now = useRef("");
  now.current = `${owner} ${m.key}`;
  const load = useCallback(async () => {
    if (!wallet) return;
    const me = wallet.publicKey, asked = `${owner} ${m.key}`;
    const got = await Promise.allSettled([conn.getBalance(me), held(ata(me, USDC, TOKEN)), held(ata(me, m.preMint, TOKEN_2022)), readTrader(conn, me), fetchLocks(conn, me)] as const);
    if (now.current !== asked) return; // the wallet or market changed while this was loading
    const v = <T,>(r: PromiseSettledResult<T>, old: T) => (r.status === "fulfilled" ? r.value : old);
    setA((o) => ({
      sol: v(got[0], o.sol * 1e9) / 1e9,
      usdc: v(got[1], o.usdc * 1e6) / 1e6,
      preRaw: v(got[2], o.preRaw),
      trader: v(got[3], o.trader as any),
      locks: v(got[4], o.locks).filter((l) => l.market.equals(marketPda(m.preMint))),
      loaded: true,
    }));
  }, [owner, m.key]);
  useEffect(() => {
    setA(empty);
    if (!wallet) return;
    load();
    const t = setInterval(() => !document.hidden && load(), 8000);
    addEventListener("unlock:refresh", load);
    return () => {
      clearInterval(t);
      removeEventListener("unlock:refresh", load);
    };
  }, [load]);
  return a;
}

export function usePaper(m: GapMarket) {
  const [p, setP] = useState<PaperLock[]>(paperLocks);
  useEffect(() => {
    const f = () => setP(paperLocks());
    addEventListener("unlock:refresh", f);
    addEventListener("storage", f);
    return () => {
      removeEventListener("unlock:refresh", f);
      removeEventListener("storage", f);
    };
  }, []);
  return p.filter((l) => l.market === m.key);
}

export const refresh = () => window.dispatchEvent(new Event("unlock:refresh"));
export const toast = (msg: string) => {
  window.dispatchEvent(new CustomEvent("unlock:toast", { detail: msg }));
};
