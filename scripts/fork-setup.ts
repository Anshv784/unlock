// Prepares a Surfpool mainnet fork for the app's fork mode (npm run dev:fork):
// deploys the Unlock program, creates both markets, and gives the fork trader SOL and USDC.
//
//   surfpool start --network mainnet --skip-signature-verification --no-tui --no-studio --no-deploy -y
//   npm run fork:setup
import { Connection, Keypair, Transaction, sendAndConfirmRawTransaction } from "@solana/web3.js";
import { readFileSync, writeFileSync } from "fs";
import { MARKETS, TOKEN, USDC } from "../app/src/chain/markets";
import { initMarketIx, marketPda, PROGRAM_ID } from "../app/src/chain/unlock";
import { FORK_TRADER } from "../app/src/chain/fork";
import { createTableIxs, sharedAccounts } from "../app/src/chain/table";

const RPC = "http://127.0.0.1:8899";
const conn = new Connection(RPC, "confirmed");
const rpc = (method: string, params: unknown[]) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());
const admin = Keypair.generate(); // only ever exists on the fork

await rpc("surfnet_setAccount", [admin.publicKey.toBase58(), { lamports: 50e9 }]);
if (!(await conn.getAccountInfo(PROGRAM_ID))?.executable) {
  // scripts/unlock.so is the build of programs/unlock. Surfpool writes it straight to the program's address,
  // so nobody needs the program's keypair or the Solana CLI.
  const so = readFileSync("scripts/unlock.so");
  for (let at = 0; at < so.length; at += 100_000) {
    const r = await rpc("surfnet_writeProgram", [PROGRAM_ID.toBase58(), so.subarray(at, at + 100_000).toString("hex"), at]);
    if (r.error) throw new Error(`writing the program: ${r.error.message}`);
  }
}
console.log("program", PROGRAM_ID.toBase58());
for (const m of MARKETS) {
  if (await conn.getAccountInfo(marketPda(m.preMint))) {
    console.log("market exists", m.company);
    continue;
  }
  const tx = new Transaction().add(initMarketIx(admin.publicKey, m));
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.feePayer = admin.publicKey;
  tx.sign(admin);
  await sendAndConfirmRawTransaction(conn, tx.serialize(), { skipPreflight: true });
  console.log("market created", m.company);
}
const shared = await sharedAccounts(process.env.MAINNET_RPC ?? "https://api.mainnet-beta.solana.com", FORK_TRADER.toBase58());
const { table, create, extend } = createTableIxs(admin.publicKey, (await conn.getSlot("finalized")) - 1, shared);
for (const ix of [create, extend]) {
  const tx = new Transaction().add(ix);
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.feePayer = admin.publicKey;
  tx.sign(admin);
  await sendAndConfirmRawTransaction(conn, tx.serialize(), { skipPreflight: true });
}
writeFileSync("app/public/table.json", JSON.stringify({ table: table.toBase58() }) + "\n");
console.log("lookup table", table.toBase58(), `${shared.length} accounts`);

await rpc("surfnet_setAccount", [FORK_TRADER.toBase58(), { lamports: 2e9 }]);
await rpc("surfnet_setTokenAccount", [FORK_TRADER.toBase58(), USDC, { amount: 2_000 * 1e6 }, TOKEN]);
console.log("fork trader funded:", FORK_TRADER.toBase58(), "2 SOL, 2000 USDC");
