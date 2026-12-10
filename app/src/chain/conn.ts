import { Connection, type VersionedTransaction } from "@solana/web3.js";

// All RPC goes through /api/rpc so the key stays on the server.
export const RPC_URL = typeof location !== "undefined" ? `${location.origin}/api/rpc` : "https://api.mainnet-beta.solana.com";
export const conn = new Connection(RPC_URL, { commitment: "confirmed", disableRetryOnRateLimit: false });

/** Send and wait by polling (no websocket through the proxy). */
export async function sendAndConfirm(tx: VersionedTransaction, onStatus?: (s: string) => void) {
  const raw = tx.serialize();
  const sig = await conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 });
  onStatus?.("sent");
  const start = Date.now();
  while (Date.now() - start < 75_000) {
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) throw Object.assign(new Error("Transaction failed"), { sig, err: st.err });
    if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return sig;
    if ((Date.now() - start) % 4000 < 1200) await conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw Object.assign(new Error("Not confirmed in time"), { sig });
}
