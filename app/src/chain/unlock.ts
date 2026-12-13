// Client for the Unlock program: instruction builders, PDAs, account decoding, and the lock transaction.
import { BorshCoder, type Idl } from "@coral-xyz/anchor";
import { BN } from "@coral-xyz/anchor";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
  type AddressLookupTableAccount,
} from "@solana/web3.js";
import idlJson from "../idl/unlock.json";
import { PERP_ASSET_MAP, TOKEN, TOKEN_2022, USDC, type GapMarket } from "./markets";
import { jupQuote, jupSwap, perpOrderIx, traderAccount } from "./legs";

export const idl = idlJson as unknown as Idl;
export const PROGRAM_ID = new PublicKey((idlJson as any).address);
export const coder = new BorshCoder(idl);
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

export const marketPda = (preMint: string) => PublicKey.findProgramAddressSync([Buffer.from("market"), new PublicKey(preMint).toBuffer()], PROGRAM_ID)[0];
export const pendingPda = (user: PublicKey) => PublicKey.findProgramAddressSync([Buffer.from("pending"), user.toBuffer()], PROGRAM_ID)[0];
export const lockPda = (user: PublicKey, id: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(id);
  return PublicKey.findProgramAddressSync([Buffer.from("lock"), user.toBuffer(), b], PROGRAM_ID)[0];
};

export function ata(owner: PublicKey, mint: string, tokenProgram: string) {
  return PublicKey.findProgramAddressSync([owner.toBuffer(), new PublicKey(tokenProgram).toBuffer(), new PublicKey(mint).toBuffer()], ATA_PROGRAM)[0];
}

export function createAtaIdempotent(payer: PublicKey, owner: PublicKey, mint: string, tokenProgram: string) {
  return new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata(owner, mint, tokenProgram), isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: new PublicKey(mint), isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: new PublicKey(tokenProgram), isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]),
  });
}

const ro = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });
const rw = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: true });
const ix = (name: string, args: any, keys: { pubkey: PublicKey; isSigner: boolean; isWritable: boolean }[]) =>
  new TransactionInstruction({ programId: PROGRAM_ID, keys, data: coder.instruction.encode(name, args) });

export function symbol16(s: string) {
  const b = new Array(16).fill(0);
  Buffer.from(s).forEach((c, i) => (b[i] = c));
  return b;
}

export function marketArgs(m: GapMarket) {
  return {
    phoenix_asset_id: new BN(m.phoenixAssetId),
    phoenix_symbol: symbol16(m.phoenixSymbol),
    tick_scale: new BN(m.tickScale),
    base_lot_decimals: m.baseLotDecimals,
    ratio_e6: new BN(Math.round(m.ratio * 1e6)),
    unlock_ts: new BN(m.unlock),
  };
}

export function initMarketIx(admin: PublicKey, m: GapMarket) {
  return ix("init_market", { args: marketArgs(m) }, [
    { pubkey: admin, isSigner: true, isWritable: true },
    rw(marketPda(m.preMint)),
    ro(new PublicKey(m.preMint)),
    ro(new PublicKey(USDC)),
    ro(new PublicKey(PERP_ASSET_MAP)),
    ro(SystemProgram.programId),
  ]);
}

/** Route sizes to try, widest first. Smaller ones give up a little price to fit both legs in 1,232 bytes. */
const ACCOUNT_BUDGETS = [40, 36, 33, 30, 27, 24, 20, -20];
const TOO_LARGE = /too large|encoding overruns|exceeds/i;
/** Keep looking after a route that is too large, or a budget with no route. Any other error is real. */
const canRetry = (e: any) => TOO_LARGE.test(String(e?.message)) || /no routes? found/i.test(String(e?.message));
const worse = (a: Error | null, b: Error) => (a && TOO_LARGE.test(a.message) ? a : b);

type Mode = "Open" | "HedgeHeld" | "Unwind";
export function beginIx(user: PublicKey, m: GapMarket, trader: PublicKey, mode: Mode, maxFeeBps: number, multiplierE9: bigint) {
  return ix("begin", { args: { mode: { [mode]: {} }, max_fee_bps: maxFeeBps, multiplier_e9: new BN(multiplierE9.toString()) } }, [
    { pubkey: user, isSigner: true, isWritable: true },
    ro(marketPda(m.preMint)),
    rw(pendingPda(user)),
    ro(new PublicKey(m.preMint)),
    ro(ata(user, m.preMint, TOKEN_2022)),
    ro(ata(user, USDC, TOKEN)),
    ro(trader),
    ro(SYSVAR_INSTRUCTIONS_PUBKEY),
    ro(SystemProgram.programId),
  ]);
}

export function commitIx(user: PublicKey, m: GapMarket, trader: PublicKey, lockId: bigint, minGapBps: number, toleranceBps: number) {
  return ix("commit", { args: { lock_id: new BN(lockId.toString()), min_gap_bps: minGapBps, hedge_tolerance_bps: toleranceBps } }, [
    { pubkey: user, isSigner: true, isWritable: true },
    rw(marketPda(m.preMint)),
    rw(pendingPda(user)),
    rw(lockPda(user, lockId)),
    ro(new PublicKey(m.preMint)),
    ro(ata(user, m.preMint, TOKEN_2022)),
    ro(ata(user, USDC, TOKEN)),
    ro(trader),
    ro(new PublicKey(PERP_ASSET_MAP)),
    ro(SystemProgram.programId),
  ]);
}

export function commitUnwindIx(user: PublicKey, m: GapMarket, trader: PublicKey, lock: PublicKey) {
  return ix("commit_unwind", {}, [
    { pubkey: user, isSigner: true, isWritable: true },
    ro(marketPda(m.preMint)),
    rw(pendingPda(user)),
    rw(lock),
    ro(ata(user, USDC, TOKEN)),
    ro(trader),
  ]);
}

// ---- the mint's live rules, read the same way the Guard reads them

export type MintRules = { decimals: number; feeBps: number; maxFeeRaw: bigint; paused: boolean; multiplier: number; multiplierE9: bigint; nextMultiplier?: { value: number; at: number } };

export async function readMintRules(conn: Connection, mint: string): Promise<MintRules> {
  const r: any = await conn.getParsedAccountInfo(new PublicKey(mint));
  const info = r.value.data.parsed.info;
  const ext = Object.fromEntries((info.extensions ?? []).map((e: any) => [e.extension, e.state]));
  const epoch = (await conn.getEpochInfo()).epoch;
  const fee = ext.transferFeeConfig;
  const f = fee ? (epoch >= fee.newerTransferFee.epoch ? fee.newerTransferFee : fee.olderTransferFee) : null;
  const s = ext.scaledUiAmountConfig;
  const now = Date.now() / 1000;
  const mult = s ? (now >= s.newMultiplierEffectiveTimestamp ? Number(s.newMultiplier) : Number(s.multiplier)) : 1;
  return {
    decimals: info.decimals,
    feeBps: f ? f.transferFeeBasisPoints : 0,
    maxFeeRaw: f ? BigInt(f.maximumFee) : 0n,
    paused: Boolean(ext.pausableConfig?.paused),
    multiplier: mult,
    multiplierE9: BigInt(Math.round(mult * 1e9)),
    nextMultiplier: s && now < s.newMultiplierEffectiveTimestamp ? { value: Number(s.newMultiplier), at: s.newMultiplierEffectiveTimestamp } : undefined,
  };
}

// ---- the lock transaction: begin → Jupiter buy → Phoenix short → commit

export type LockPlan = {
  tx: VersionedTransaction;
  lockId: bigint;
  route: string;
  bytes: number;
  usdcIn: number;
  expectedUi: number;
  shortUnits: number;
  refPx: number;
  quotedPx: number;
  gapBps: number;
  priceImpactPct: number;
};

export async function buildLock(o: {
  conn: Connection;
  rpcUrl: string;
  user: PublicKey;
  m: GapMarket;
  usdc: number;
  minGapBps: number;
  maxFeeBps: number;
  toleranceBps?: number;
  ownAlts?: AddressLookupTableAccount[];
  refPx?: number;
}): Promise<LockPlan> {
  const { conn, user, m } = o;
  const rules = await readMintRules(conn, m.preMint);
  const trader = await traderAccount(user.toBase58());
  const amount = BigInt(Math.round(o.usdc * 1e6));
  let last: Error | null = null;
  for (const maxAccounts of ACCOUNT_BUDGETS) {
    try {
      const quote = await jupQuote(USDC, m.preMint, amount, maxAccounts, 150);
      // Jupiter's outAmount is already net of the issuer's transfer fee. Scale raw units to UI tokens.
      const ui = (Number(quote.outAmount) / 10 ** rules.decimals) * rules.multiplier;
      const shares = ui * m.ratio;
      const short = await perpOrderIx({ rpcUrl: o.rpcUrl, authority: user.toBase58(), symbol: m.phoenixSymbol, side: "short", units: shares, ref: o.refPx });
      const swap = await jupSwap(conn, user.toBase58(), quote);
      const lockId = BigInt(Date.now());
      const ixs = [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20_000 }),
        createAtaIdempotent(user, user, m.preMint, TOKEN_2022),
        beginIx(user, m, trader, "Open", o.maxFeeBps, rules.multiplierE9),
        ...swap.ixs,
        short.ix,
        commitIx(user, m, trader, lockId, o.minGapBps, o.toleranceBps ?? 600),
      ];
      const { blockhash } = await conn.getLatestBlockhash();
      const msg = new TransactionMessage({ payerKey: user, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message([...swap.alts, ...(o.ownAlts ?? [])]);
      const tx = new VersionedTransaction(msg);
      const bytes = tx.serialize().length;
      if (bytes > 1232) throw new Error(`too large: ${bytes} bytes`);
      const quotedPx = o.usdc / ui;
      return {
        tx,
        lockId,
        route: swap.route,
        bytes,
        usdcIn: o.usdc,
        expectedUi: ui,
        shortUnits: short.units,
        refPx: short.px,
        quotedPx,
        gapBps: Math.round((1 - quotedPx / (short.px * m.ratio)) * 10_000),
        priceImpactPct: Number(quote.priceImpactPct) * 100,
      };
    } catch (e: any) {
      if (!canRetry(e)) throw e;
      last = worse(last, e);
    }
  }
  throw TOO_LARGE.test(last?.message ?? "") ? new Error("No route small enough to fit both legs in one transaction right now. Try again in a moment.") : last!;
}


/** Close a lock early: sell the pre-IPO token back to USDC and cover the short, in one transaction. */
export async function buildUnwind(o: { conn: Connection; rpcUrl: string; user: PublicKey; m: GapMarket; lock: LockAccount; preRawToSell: bigint; ownAlts?: AddressLookupTableAccount[] }) {
  const { conn, user, m, lock } = o;
  const rules = await readMintRules(conn, m.preMint);
  const trader = await traderAccount(user.toBase58());
  const step = 10 ** m.baseLotDecimals;
  const coverUnits = Number(lock.shortLots) / step;
  let last: Error | null = null;
  for (const maxAccounts of ACCOUNT_BUDGETS) {
    try {
      const quote = await jupQuote(m.preMint, USDC, o.preRawToSell, maxAccounts, 150);
      const cover = await perpOrderIx({ rpcUrl: o.rpcUrl, authority: user.toBase58(), symbol: m.phoenixSymbol, side: "cover", units: coverUnits });
      const swap = await jupSwap(conn, user.toBase58(), quote);
      const ixs = [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
        ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20_000 }),
        createAtaIdempotent(user, user, USDC, TOKEN),
        beginIx(user, m, trader, "Unwind", 10_000, rules.multiplierE9),
        ...swap.ixs,
        cover.ix,
        commitUnwindIx(user, m, trader, lock.address),
      ];
      const { blockhash } = await conn.getLatestBlockhash();
      const tx = new VersionedTransaction(new TransactionMessage({ payerKey: user, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message([...swap.alts, ...(o.ownAlts ?? [])]));
      const bytes = tx.serialize().length;
      if (bytes > 1232) throw new Error(`too large: ${bytes} bytes`);
      return { tx, bytes, route: swap.route, usdcOut: Number(quote.outAmount) / 1e6, coverUnits: cover.units, coverPx: cover.px };
    } catch (e: any) {
      if (!canRetry(e)) throw e;
      last = worse(last, e);
    }
  }
  throw TOO_LARGE.test(last?.message ?? "") ? new Error("No route small enough to fit both legs in one transaction right now. Try again in a moment.") : last!;
}

// ---- decoding

export type LockAccount = {
  address: PublicKey;
  owner: PublicKey;
  market: PublicKey;
  id: bigint;
  mode: string;
  preRaw: bigint;
  shares: number;
  costUsdc: number;
  refPx: number;
  gapBps: number;
  shortLots: bigint;
  feeBps: number;
  multiplier: number;
  openedAt: number;
  unlockTs: number;
  closedAt: number;
  proceedsUsdc: number;
  hedgePnl: number;
};

export function decodeLock(address: PublicKey, data: Buffer): LockAccount {
  const a: any = coder.accounts.decode("Lock", data);
  return {
    address,
    owner: a.owner,
    market: a.market,
    id: BigInt(a.id.toString()),
    mode: Object.keys(a.mode)[0],
    preRaw: BigInt(a.pre_raw.toString()),
    shares: Number(a.shares_e9.toString()) / 1e9,
    costUsdc: Number(a.cost_usdc.toString()) / 1e6,
    refPx: Number(a.ref_price_micro.toString()) / 1e6,
    gapBps: a.gap_bps,
    shortLots: BigInt(a.short_lots.toString()),
    feeBps: a.rules.fee_bps,
    multiplier: Number(a.rules.multiplier_e9.toString()) / 1e9,
    openedAt: Number(a.opened_at.toString()),
    unlockTs: Number(a.unlock_ts.toString()),
    closedAt: Number(a.closed_at.toString()),
    proceedsUsdc: Number(a.proceeds_usdc.toString()) / 1e6,
    hedgePnl: Number(a.hedge_pnl.toString()) / 1e6,
  };
}

export async function fetchLocks(conn: Connection, owner: PublicKey): Promise<LockAccount[]> {
  const disc = (idlJson as any).accounts.find((a: any) => a.name === "Lock").discriminator as number[];
  const rows = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [{ memcmp: { offset: 0, bytes: bs58(Buffer.from(disc)) } }, { memcmp: { offset: 8, bytes: owner.toBase58() } }],
  });
  return rows.map((r) => decodeLock(r.pubkey, r.account.data as Buffer)).sort((a, b) => b.openedAt - a.openedAt);
}

import bs58lib from "bs58";
const bs58 = (b: Buffer) => bs58lib.encode(b);
