import type { PublicKey } from "@solana/web3.js";
import { conn } from "../chain/conn";
import { TOKEN, TOKEN_2022, USDC, type GapMarket } from "../chain/markets";
import { readTrader } from "../chain/phoenixRead";
import { ata, marketPda, PROGRAM_ID } from "../chain/unlock";

/** Accounts the fork must keep (your balances, positions and receipts); everything else is re-pulled from mainnet. */
export async function forkKeep(user: PublicKey, m: GapMarket) {
  const trader = await readTrader(conn, user).catch(() => null);
  return [user, PROGRAM_ID, marketPda(m.preMint), ata(user, USDC, TOKEN), ata(user, m.preMint, TOKEN_2022), ...(trader ? [trader.address] : [])];
}
