// Wallet Standard (Phantom, Solflare, Backpack, ...) on mainnet.
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { useEffect, useState } from "react";

const CHAIN = "solana:mainnet";
export type Connected = { name: string; icon: string; publicKey: PublicKey; sign: (tx: VersionedTransaction) => Promise<VersionedTransaction>; wallet?: Wallet };

export function detectWallets() {
  return getWallets()
    .get()
    .filter((w) => w.chains.some((c) => c.startsWith("solana:")) && "solana:signTransaction" in w.features)
    .map((w) => ({ name: w.name, icon: w.icon, wallet: w }));
}

export function useWallets() {
  const [list, setList] = useState(detectWallets);
  useEffect(() => {
    const { on } = getWallets();
    const f = () => setList(detectWallets());
    const a = on("register", f), b = on("unregister", f);
    return () => (a(), b());
  }, []);
  return list;
}

export async function connect(w: Wallet, silent = false): Promise<Connected> {
  const c = (w.features as any)["standard:connect"];
  const res = c ? await c.connect(silent ? { silent: true } : undefined) : { accounts: w.accounts };
  const account: WalletAccount | undefined = res.accounts[0] ?? w.accounts[0];
  if (!account) throw new Error("The wallet didn't share an account");
  const signTx = (w.features as any)["solana:signTransaction"];
  localStorage.setItem("unlock-wallet", w.name);
  return {
    name: w.name,
    icon: w.icon,
    wallet: w,
    publicKey: new PublicKey(account.address),
    async sign(tx) {
      const [out] = await signTx.signTransaction({ account, transaction: tx.serialize(), chain: CHAIN });
      return VersionedTransaction.deserialize(out.signedTransaction);
    },
  };
}

/** The wallet can switch account or drop the connection on its own. */
export function onWalletChange(c: Connected, f: () => void) {
  const ev = (c.wallet?.features as any)?.["standard:events"];
  return ev ? (ev.on("change", f) as () => void) : () => {};
}

export async function disconnect(c: Connected) {
  localStorage.removeItem("unlock-wallet");
  if (!c.wallet) return;
  const f = (c.wallet.features as any)["standard:disconnect"];
  if (f) await f.disconnect().catch(() => {});
}

export const lastWallet = () => localStorage.getItem("unlock-wallet");

/** Fork mode only: act as a public wallet that has a Phoenix account. The fork skips signature checks,
 *  so "signing" just fills in a random signature to keep every transaction id unique. */
export const FORK_NAME = "Fork trader";
export function forkTrader(publicKey: PublicKey): Connected {
  localStorage.setItem("unlock-wallet", FORK_NAME);
  const icon = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#2b8a90"/><path d="M7 12h10M12 7v10" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg>');
  return {
    name: FORK_NAME,
    icon,
    publicKey,
    async sign(tx) {
      tx.signatures[0] = crypto.getRandomValues(new Uint8Array(64));
      return tx;
    },
  };
}
