// Paper locks: the same trade, priced from a live Jupiter quote, with the short simulated against Phoenix on
// mainnet, and no wallet or money. Saved in this browser only.
import { ComputeBudgetProgram, Connection, PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { jupQuote, perpOrderIx, type Quote } from "./legs";
import { USDC, type GapMarket } from "./markets";
import type { MintRules } from "./unlock";
import { PERP_TAKER_FEE } from "../lib/model";

/** Simulating an order needs some wallet that already has a Phoenix account. This is a public one; nothing is
 *  signed or sent. */
const PROBE = new PublicKey("3rfdTMbT31U3b9bq1zwJZ4Jbg7feEJHRC7UtHnEAypX5");
const KEY = "unlock-paper-locks";

export type Check = { label: string; value: string; ok: boolean };
export type PaperLock = {
  id: number;
  market: GapMarket["key"];
  openedAt: number;
  usdc: number;
  tokens: number;
  preRaw: string;
  shares: number;
  short: number;
  entry: number;
  gap: number;
  collateral: number;
  route: string;
  closedAt?: number;
  proceeds?: number;
  shortPnl?: number;
};
export type PaperPlan = { lock: PaperLock; checks: Check[]; ok: boolean };

const routeOf = (q: Quote) => [...new Set(q.routePlan.map((r) => r.swapInfo.label))].join(" → ");

/** Would Phoenix fill this order on mainnet right now, within 0.3% of its mark? */
async function probeShort(conn: Connection, rpcUrl: string, m: GapMarket, units: number) {
  const o = await perpOrderIx({ rpcUrl, authority: PROBE.toBase58(), symbol: m.phoenixSymbol, side: "short", units, slip: 0.003 });
  const { blockhash } = await conn.getLatestBlockhash();
  const msg = new TransactionMessage({ payerKey: PROBE, recentBlockhash: blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), o.ix] });
  const s = await conn.simulateTransaction(new VersionedTransaction(msg.compileToV0Message()), { sigVerify: false, replaceRecentBlockhash: true });
  return { units: o.units, px: o.px, fills: !s.value.err };
}

export async function planPaper(o: { conn: Connection; rpcUrl: string; m: GapMarket; usdc: number; rules: MintRules; minGap: number; maxFee: number; collateralPct: number }): Promise<PaperPlan> {
  const { m, rules } = o;
  const quote = await jupQuote(USDC, m.preMint, BigInt(Math.round(o.usdc * 1e6)), 40, 150);
  const tokens = (Number(quote.outAmount) / 10 ** rules.decimals) * rules.multiplier; // already net of the issuer's fee
  const shares = tokens * m.ratio;
  const s = await probeShort(o.conn, o.rpcUrl, m, shares);
  const gap = 1 - o.usdc / (shares * s.px);
  const pc = (v: number, d = 2) => `${(v * 100).toFixed(d)}%`;
  const checks: Check[] = [
    { label: "Issuer fee within your limit", value: `${rules.feeBps / 100}%`, ok: rules.feeBps <= o.maxFee * 100 },
    { label: "Transfers open", value: rules.paused ? "paused" : "open", ok: !rules.paused },
    { label: "Phoenix fills the short on mainnet", value: s.fills ? "within 0.3%" : "not at this size", ok: s.fills },
    { label: "Short matches the tokens", value: pc(s.units / shares, 1), ok: Math.abs(1 - s.units / shares) <= 0.06 },
    { label: "Gap above your minimum", value: pc(gap), ok: gap * 100 >= o.minGap },
  ];
  return {
    ok: checks.every((c) => c.ok),
    checks,
    lock: { id: Date.now(), market: m.key, openedAt: Math.floor(Date.now() / 1000), usdc: o.usdc, tokens, preRaw: quote.outAmount, shares, short: s.units, entry: s.px, gap, collateral: s.units * s.px * o.collateralPct, route: routeOf(quote) },
  };
}

/** Close a paper lock at a live Jupiter sell quote and the current Phoenix mark. */
export async function closePaper(l: PaperLock, m: GapMarket, mark: number): Promise<PaperLock> {
  const quote = await jupQuote(m.preMint, USDC, BigInt(l.preRaw), 40, 150);
  const fees = l.short * (l.entry + mark) * PERP_TAKER_FEE;
  return { ...l, closedAt: Math.floor(Date.now() / 1000), proceeds: Number(quote.outAmount) / 1e6, shortPnl: l.short * (l.entry - mark) - fees };
}

export function paperLocks(): PaperLock[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}
export function savePaper(l: PaperLock) {
  const rest = paperLocks().filter((x) => x.id !== l.id);
  try {
    localStorage.setItem(KEY, JSON.stringify([l, ...rest].slice(0, 50)));
  } catch {}
}
