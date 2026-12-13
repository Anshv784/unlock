// The gap, priced. All inputs come from CoinGecko (prices) and the mint (fee); nothing here is a guess
// except the risk-free rate, which is stated.

export const PERP_TAKER_FEE = 0.00035; // Phoenix taker fee on ANT and SPCX
export const RISK_FREE = 0.045; // USD cash rate used to discount the conversion payout

export type GapModel = {
  gap: number; // 1 - pre / listed
  days: number;
  years: number;
  convertReturn: number; // what you make per $1 if it converts, after the issuer's fee on the way in and out
  apr: number;
  failOdds: number; // market-implied chance the conversion never happens
  breakEvenListed: number; // listed price where buying the pre-IPO token unhedged breaks even at unlock
};

export function gapModel(o: { pre: number; listed: number; ratio: number; unlock: number; feeBps: number; now?: number }): GapModel {
  const now = o.now ?? Date.now() / 1000;
  const years = Math.max(1 / 365, (o.unlock - now) / (365 * 86_400));
  const fee = o.feeBps / 10_000;
  const value = o.listed * o.ratio;
  const gap = value > 0 ? 1 - o.pre / value : 0;
  // Buy pays the fee once on receipt; conversion at unlock pays it once more.
  const convertReturn = (value * (1 - fee) * (1 - fee)) / o.pre - 1;
  const apr = Math.pow(1 + convertReturn, 1 / years) - 1;
  // pre = (1 - p) · value · fees · e^(-r·t)  →  p
  const df = Math.exp(-RISK_FREE * years);
  const failOdds = Math.min(1, Math.max(0, 1 - o.pre / (value * (1 - fee) * (1 - fee) * df)));
  return { gap, days: (o.unlock - now) / 86_400, years, convertReturn, apr, failOdds, breakEvenListed: o.pre / (o.ratio * (1 - fee) * (1 - fee)) };
}

/** Holding a short from now to unlock: average hourly funding (USD per unit) → yearly rate on notional. Positive = the short earns. */
export function fundingAnnual(points: { amount: number; mark: number }[]) {
  if (!points.length) return 0;
  const hourly = points.reduce((s, p) => s + p.amount / p.mark, 0) / points.length;
  return hourly * 24 * 365;
}

/** What a lock pays: the gap at entry, less fees, plus or minus funding to unlock. Per $1 of pre-IPO bought. */
export function lockedReturn(g: GapModel, fundingApr: number) {
  const perp = 2 * PERP_TAKER_FEE;
  return g.convertReturn + fundingApr * g.years * (1 + g.convertReturn) - perp * (1 + g.convertReturn);
}

/** Where the short gets liquidated. The token's gain doesn't help here: it sits in your wallet, not on Phoenix.
 *  Equity = collateral + entry − price (per share) hits maintenance × price. */
export function shortSafety(o: { entry: number; collateralPct: number; maxLeverage: number }) {
  const maintenance = 0.5 / o.maxLeverage;
  const price = (o.entry * (1 + o.collateralPct)) / (1 + maintenance);
  return { price, rise: price / o.entry - 1 };
}

/** The biggest climb the listed share has made inside any window of `days`, from daily closes. */
export function biggestClimb(rows: { t: number; listed: number }[], days = 30) {
  let best = 0;
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length && rows[j].t - rows[i].t <= days * 86_400_000; j++) best = Math.max(best, rows[j].listed / rows[i].listed - 1);
  return best;
}
