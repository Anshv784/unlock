// The two market legs of a lock, as plain web3.js instructions:
// a Jupiter swap (buy or sell the pre-IPO token) and a Phoenix market order (short or cover the stock).
import { createPhoenixClient, getPhoenixTraderAddress, Side } from "@ellipsis-labs/rise";
import { AddressLookupTableAccount, Connection, PublicKey, TransactionInstruction } from "@solana/web3.js";

export const PHOENIX_API = "https://perp-api.phoenix.trade";
const JUP = "https://lite-api.jup.ag/swap/v1";

let phoenix: ReturnType<typeof createPhoenixClient> | null = null;
export function phoenixClient(rpcUrl: string) {
  phoenix ??= createPhoenixClient({ apiUrl: PHOENIX_API, rpcUrl, exchangeMetadata: { stream: false } });
  return phoenix;
}

// @solana/kit AccountRole: 0 readonly, 1 writable, 2 readonly signer, 3 writable signer
export function kitToWeb3(ix: any): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programAddress),
    keys: ix.accounts.map((a: any) => ({ pubkey: new PublicKey(a.address), isSigner: a.role >= 2, isWritable: a.role === 1 || a.role === 3 })),
    data: Buffer.from(ix.data),
  });
}

function jupToWeb3(ix: any): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(ix.programId),
    keys: ix.accounts.map((a: any) => ({ pubkey: new PublicKey(a.pubkey), isSigner: a.isSigner, isWritable: a.isWritable })),
    data: Buffer.from(ix.data, "base64"),
  });
}

export async function phoenixMark(symbol: string): Promise<number> {
  const r = await fetch(`${PHOENIX_API}/v1/market/${symbol}/mark-price`).then((r) => r.json());
  return Number(r.markPrice.price);
}

/** The trader account PDA Phoenix derives for an authority (cross margin, subaccount 0). */
export async function traderAccount(authority: string): Promise<PublicKey> {
  return new PublicKey(await getPhoenixTraderAddress(authority as any, 0, 0));
}

/** Market order on Phoenix that must fill in full or the whole transaction reverts. */
export async function perpOrderIx(o: { rpcUrl: string; authority: string; symbol: string; side: "short" | "cover"; units: number; slip?: number; ref?: number }) {
  const c: any = phoenixClient(o.rpcUrl);
  await c.exchange.ready();
  const m: any = c.exchange.market(o.symbol);
  const px = o.ref ?? (await phoenixMark(o.symbol));
  const step = 10 ** m.baseLotsDecimals;
  const units = Math.floor(o.units * step) / step;
  if (units <= 0) throw new Error(`Size below one Phoenix lot (${1 / step} ${o.symbol})`);
  const slip = o.slip ?? 0.01;
  const packet = await c.orderPackets.buildMarketOrderPacket({
    symbol: o.symbol,
    side: o.side === "short" ? Side.Ask : Side.Bid,
    baseUnits: units.toFixed(m.baseLotsDecimals),
    priceLimitUsd: (o.side === "short" ? px * (1 - slip) : px * (1 + slip)).toFixed(4),
    minBaseUnitsToFill: units.toFixed(m.baseLotsDecimals),
  });
  const ix = await c.ixs.buildPlaceMarketOrder({ authority: o.authority, symbol: o.symbol, orderPacket: packet, traderPdaIndex: 0, traderSubaccountIndex: 0 });
  return { ix: kitToWeb3(ix), units, lots: Math.round(units * step), px, baseLotsDecimals: m.baseLotsDecimals as number };
}

export type Quote = { inAmount: string; outAmount: string; priceImpactPct: string; routePlan: any[] };

// Market makers that reprice off chain every slot. A local fork can't follow them, so fork mode routes around them.
const LIVE_ONLY_DEXES = "BisonFi,GoonFi V2,GoonFi,HumidiFi,SolFi,SolFi V2,TesseraV,ZeroFi,AlphaQ,Scorch,Obric V2";
const ON_FORK = (import.meta as any).env?.VITE_FORK === "1" || (typeof process !== "undefined" && process.env?.FORK === "1");

export async function jupQuote(inputMint: string, outputMint: string, amount: bigint, maxAccounts = 40, slippageBps = 100): Promise<Quote> {
  const q = new URLSearchParams({ inputMint, outputMint, amount: amount.toString(), slippageBps: String(slippageBps), maxAccounts: String(Math.abs(maxAccounts)), ...(ON_FORK ? { excludeDexes: LIVE_ONLY_DEXES } : {}), ...(maxAccounts < 0 ? { onlyDirectRoutes: "true" } : {}) });
  const quote = await fetch(`${JUP}/quote?${q}`).then((r) => r.json());
  if (!quote.routePlan) throw new Error(quote.error ?? "No route");
  return quote;
}

export async function jupSwap(conn: Connection, user: string, quote: Quote) {
  const res = await fetch(`${JUP}/swap-instructions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quoteResponse: quote, userPublicKey: user, wrapAndUnwrapSol: false, dynamicComputeUnitLimit: false }),
  }).then((r) => r.json());
  if (!res.swapInstruction) throw new Error(res.error ?? "Jupiter could not build the swap");
  const ixs = [...(res.setupInstructions ?? []).map(jupToWeb3), jupToWeb3(res.swapInstruction), ...(res.cleanupInstruction ? [jupToWeb3(res.cleanupInstruction)] : [])];
  const alts = (await Promise.all((res.addressLookupTableAddresses ?? []).map((a: string) => conn.getAddressLookupTable(new PublicKey(a)))))
    .map((r) => r.value)
    .filter((v): v is AddressLookupTableAccount => Boolean(v));
  return { ixs, alts, route: quote.routePlan.map((r: any) => r.swapInfo.label).join(" → ") };
}
