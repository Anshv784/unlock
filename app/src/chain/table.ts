// Unlock's own address lookup table. Every lock touches the same dozen Phoenix and Unlock accounts, so listing
// them once takes about 400 bytes off the transaction and leaves room for three-hop Jupiter routes.
import { AddressLookupTableAccount, AddressLookupTableProgram, Connection, PublicKey, SystemProgram, SYSVAR_INSTRUCTIONS_PUBKEY } from "@solana/web3.js";
import { perpOrderIx, traderAccount } from "./legs";
import { MARKETS, PERP_ASSET_MAP, TOKEN, TOKEN_2022, USDC } from "./markets";
import { marketPda } from "./unlock";

/** The accounts every user shares. `anyTrader` is only used to ask Phoenix which accounts an order needs. */
export async function sharedAccounts(rpcUrl: string, anyTrader: string): Promise<PublicKey[]> {
  const personal = new Set([anyTrader, (await traderAccount(anyTrader)).toBase58()]);
  const keys = new Set<string>([PERP_ASSET_MAP, USDC, TOKEN, TOKEN_2022, SystemProgram.programId.toBase58(), SYSVAR_INSTRUCTIONS_PUBKEY.toBase58()]);
  for (const m of MARKETS) {
    keys.add(m.preMint).add(marketPda(m.preMint).toBase58());
    const { ix } = await perpOrderIx({ rpcUrl, authority: anyTrader, symbol: m.phoenixSymbol, side: "short", units: 1 });
    for (const k of ix.keys) if (!personal.has(k.pubkey.toBase58())) keys.add(k.pubkey.toBase58());
  }
  return [...keys].map((k) => new PublicKey(k));
}

export function createTableIxs(payer: PublicKey, recentSlot: number, addresses: PublicKey[]) {
  const [create, table] = AddressLookupTableProgram.createLookupTable({ authority: payer, payer, recentSlot });
  return { table, create, extend: AddressLookupTableProgram.extendLookupTable({ lookupTable: table, authority: payer, payer, addresses }) };
}

let cached: Promise<AddressLookupTableAccount[]> | null = null;
/** The table's address is in /table.json (written by fork:setup). No table just means shorter routes. */
export function loadTable(conn: Connection): Promise<AddressLookupTableAccount[]> {
  cached ??= fetch("/table.json")
    .then((r) => (r.ok && r.headers.get("content-type")?.includes("json") ? r.json() : null))
    .then(async (j) => (j?.table ? [(await conn.getAddressLookupTable(new PublicKey(j.table))).value].filter((v): v is AddressLookupTableAccount => !!v) : []))
    .catch(() => []);
  return cached;
}
