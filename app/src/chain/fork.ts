// Mainnet-fork mode (npm run dev:fork): the app trades against a local Surfpool copy of mainnet.
// Same programs, same accounts, same Jupiter routes; nothing is real money. Signature checks are off on the
// fork, so the demo acts as a public wallet that already has a Phoenix account.
import { Connection, PublicKey, type VersionedTransaction } from "@solana/web3.js";

export const IS_FORK = (import.meta as any).env?.VITE_FORK === "1";
/** A mainnet wallet with a registered Phoenix trader account (public, seen in Phoenix's own transactions). */
export const FORK_TRADER = new PublicKey("3rfdTMbT31U3b9bq1zwJZ4Jbg7feEJHRC7UtHnEAypX5");
// mainnet reads go through our proxy: the public RPC refuses browser requests
const MAINNET = typeof location !== "undefined" ? `${location.origin}/api/rpc?mainnet=1` : "https://api.mainnet-beta.solana.com";
const LAST_RESTART_SLOT = "SysvarLastRestartS1ot1111111111111111111111";

async function rpc(method: string, params: unknown[]) {
  const r = await fetch("/api/rpc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  return r.json();
}

/** The fork copies accounts once. Before a trade, re-pull everything it touches and catch the clock up to mainnet. */
export async function syncFork(conn: Connection, tx: VersionedTransaction, keep: PublicKey[]) {
  const alts = [];
  for (const l of tx.message.addressTableLookups) {
    const r = await conn.getAddressLookupTable(l.accountKey);
    if (r.value) alts.push(r.value);
  }
  const keys = tx.message.getAccountKeys({ addressLookupTableAccounts: alts });
  const all = [...keys.staticAccountKeys, ...(keys.accountKeysFromLookups?.writable ?? []), ...(keys.accountKeysFromLookups?.readonly ?? [])];
  const skip = new Set(keep.map((k) => k.toBase58()));
  await Promise.all(all.filter((k) => !skip.has(k.toBase58())).map((k) => rpc("surfnet_resetAccount", [k.toBase58(), { includeOwnedAccounts: false }])));
  const main = new Connection(MAINNET);
  const [slot, sysvar] = await Promise.all([main.getSlot(), main.getAccountInfo(new PublicKey(LAST_RESTART_SLOT))]);
  // Phoenix only trades when its acknowledged restart slot equals this sysvar; the fork starts it at 0.
  if (sysvar) await rpc("surfnet_setAccount", [LAST_RESTART_SLOT, { lamports: sysvar.lamports, data: Buffer.from(sysvar.data).toString("hex"), owner: sysvar.owner.toBase58() }]);
  await rpc("surfnet_timeTravel", [{ absoluteSlot: slot + 2 }]);
}
