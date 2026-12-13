// End-to-end lock on a local fork of mainnet (Surfpool, signature checks off).
// Acts as a wallet that already has a Phoenix account, buys a pre-IPO token with USDC through Jupiter,
// shorts the listed stock on Phoenix, and lets the Unlock program verify both legs in one transaction.
//
//   surfpool start --network mainnet --skip-signature-verification --no-tui --no-studio --no-deploy -y
//   npm run fork:setup
//   npm run test:fork -- [anthropic|spacex] [usd]
import { Connection, Keypair, PublicKey, Transaction, sendAndConfirmRawTransaction } from "@solana/web3.js";
import { existsSync, readFileSync } from "fs";
import { MARKETS, USDC, TOKEN } from "../app/src/chain/markets";
import { ata, buildLock, decodeLock, initMarketIx, lockPda, marketPda, readMintRules } from "../app/src/chain/unlock";

const RPC = "http://127.0.0.1:8899";
const MAINNET = process.env.MAINNET_RPC ?? "https://api.mainnet-beta.solana.com";
const conn = new Connection(RPC, "confirmed");
const m = MARKETS.find((x) => x.key === (process.argv[2] ?? "anthropic"))!;
const usd = Number(process.argv[3] ?? 25);
// A mainnet wallet with a registered Phoenix trader account (public, from Phoenix's own transactions).
const WHO = new PublicKey(process.env.WHO ?? "3rfdTMbT31U3b9bq1zwJZ4Jbg7feEJHRC7UtHnEAypX5");
const admin = Keypair.generate();

const rpc = (method: string, params: any[]) => fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((r) => r.json());

async function send(tx: Transaction | any, signers: Keypair[] = []) {
  if (tx instanceof Transaction) {
    tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
    tx.feePayer ??= signers[0]?.publicKey;
    if (signers.length) tx.sign(...signers);
    return sendAndConfirmRawTransaction(conn, tx.serialize({ requireAllSignatures: false, verifySignatures: false }), { skipPreflight: true });
  }
  return sendAndConfirmRawTransaction(conn, Buffer.from(tx.serialize()), { skipPreflight: true });
}

async function alts(tx: any) {
  const out = [];
  for (const l of tx.message.addressTableLookups) {
    const r = await conn.getAddressLookupTable(l.accountKey);
    if (r.value) out.push(r.value);
  }
  return out;
}

async function main() {
  console.log(`fork test: ${m.company}, $${usd}, as ${WHO.toBase58().slice(0, 6)}…`);
  await rpc("surfnet_setAccount", [admin.publicKey.toBase58(), { lamports: 50e9 }]);
  await rpc("surfnet_setAccount", [WHO.toBase58(), { lamports: 2e9 }]);
  await rpc("surfnet_setTokenAccount", [WHO.toBase58(), USDC, { amount: 1_000 * 1e6 }, TOKEN]);

  if (!(await conn.getAccountInfo(marketPda(m.preMint)))) {
    const sig = await send(new Transaction().add(initMarketIx(admin.publicKey, m)), [admin]);
    console.log("market created", sig.slice(0, 12));
  }
  const rules = await readMintRules(conn, m.preMint);
  console.log("mint rules", rules);

  const table = existsSync("app/public/table.json") ? JSON.parse(readFileSync("app/public/table.json", "utf8")).table : null;
  const own = table ? (await conn.getAddressLookupTable(new PublicKey(table))).value : null;
  const plan = await buildLock({ conn, ownAlts: own ? [own] : [], rpcUrl: MAINNET, user: WHO, m, usdc: usd, minGapBps: Number(process.env.MINGAP ?? 500), maxFeeBps: Number(process.env.MAXFEE ?? 150) });
  console.log(`plan: ${plan.bytes} bytes, route ${plan.route}, expect ${plan.expectedUi.toFixed(4)} ${m.preSymbol}, short ${plan.shortUnits} ${m.phoenixSymbol} @ ${plan.refPx}, quoted gap ${(plan.gapBps / 100).toFixed(2)}%`);
  // The fork clones accounts once; re-pull every account the transaction touches so prices and Phoenix state are live.
  const keys = plan.tx.message.getAccountKeys({ addressLookupTableAccounts: await alts(plan.tx) });
  const all = [...keys.staticAccountKeys, ...(keys.accountKeysFromLookups?.writable ?? []), ...(keys.accountKeysFromLookups?.readonly ?? [])];
  const skip = new Set([WHO.toBase58(), marketPda(m.preMint).toBase58(), ata(WHO, USDC, TOKEN).toBase58()]);
  for (const k of all) if (!skip.has(k.toBase58()) && !k.toBase58().startsWith("AYuh")) await rpc("surfnet_resetAccount", [k.toBase58(), { includeOwnedAccounts: false }]);
  // Phoenix only trades when its acknowledged restart slot equals the LastRestartSlot sysvar; the fork starts it at 0.
  await rpc("surfnet_setAccount", ["SysvarLastRestartS1ot1111111111111111111111", { lamports: 946560, data: "28beb00e00000000", owner: "Sysvar1111111111111111111111111111111111111" }]);
  // The fork's clock drifts behind mainnet; Phoenix rejects prices from "the future", so catch the clock up.
  const mainSlot = await new Connection(MAINNET).getSlot();
  await rpc("surfnet_timeTravel", [{ absoluteSlot: mainSlot + 2 }]);
  await rpc("surfnet_timeTravel", [{ slot: mainSlot + 2 }]);
  console.log("fork slot", await conn.getSlot(), "mainnet", mainSlot);
  const sim = await conn.simulateTransaction(plan.tx, { sigVerify: false, replaceRecentBlockhash: true });
  if (sim.value.err) {
    console.log("SIM FAILED", JSON.stringify(sim.value.err)); console.log((sim.value.logs ?? []).filter((l) => l.includes("Error Message")).join("\n"));
    console.log((sim.value.logs ?? []).filter((l) => /unlock|Program AYuh|Error|error|failed|Guard|gap/i.test(l)).slice(-25).join("\n"));
    process.exit(1);
  }
  console.log("sim ok, CU", sim.value.unitsConsumed);
  const sig = await send(plan.tx);
  console.log("lock tx", sig);
  const addr = lockPda(WHO, plan.lockId);
  const acc = await conn.getAccountInfo(addr);
  const l = decodeLock(addr, acc!.data as Buffer);
  console.log("LOCK RECEIPT", {
    pre: Number(l.preRaw) / 1e9,
    shares: l.shares,
    cost: l.costUsdc,
    phoenixMark: l.refPx,
    gap: `${(l.gapBps / 100).toFixed(2)}%`,
    shortLots: l.shortLots.toString(),
    issuerFee: `${l.feeBps / 100}%`,
    multiplier: l.multiplier,
    hedgeFees: l.hedgePnl,
  });
  const bal = await conn.getTokenAccountBalance(ata(WHO, m.preMint, "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"));
  console.log("wallet now holds", bal.value.uiAmountString, m.preSymbol);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
