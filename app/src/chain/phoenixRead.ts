// Read a Phoenix trader account straight from chain, with the same offsets the program uses.
import type { Connection, PublicKey } from "@solana/web3.js";
import { traderAccount } from "./legs";

export type TraderState = { address: PublicKey; exists: boolean; collateral: number; positions: Map<number, bigint> };

export async function readTrader(conn: Connection, authority: PublicKey): Promise<TraderState> {
  const address = await traderAccount(authority.toBase58());
  const acc = await conn.getAccountInfo(address);
  const positions = new Map<number, bigint>();
  if (!acc) return { address, exists: false, collateral: 0, positions };
  const d = acc.data;
  const collateral = Number(d.readBigInt64LE(88)) / 1e6;
  const len = Number(d.readBigUInt64LE(224));
  for (let i = 0; i < len && 240 + (i + 1) * 40 <= d.length; i++) {
    const o = 240 + i * 40;
    positions.set(Number(d.readBigUInt64LE(o)), d.readBigInt64LE(o + 8));
  }
  return { address, exists: true, collateral, positions };
}
