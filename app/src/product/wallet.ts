// Wallet Standard (Phantom, Solflare, Backpack, ...) on mainnet.
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { PublicKey, VersionedTransaction } from "@solana/web3.js";
import { useEffect, useState } from "react";

const CHAIN = "solana:mainnet";
export type Connected = { name: string; icon: string; publicKey: PublicKey; sign: (tx: VersionedTransaction) => Promise<VersionedTransaction>; wallet: Wallet };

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

export async function disconnect(c: Connected) {
  localStorage.removeItem("unlock-wallet");
  const f = (c.wallet.features as any)["standard:disconnect"];
  if (f) await f.disconnect().catch(() => {});
}

export const lastWallet = () => localStorage.getItem("unlock-wallet");
