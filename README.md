# Unlock

**CoinGecko finds and prices the pre-IPO gap. One guarded Solana transaction locks it.**

Anthropic's pre-IPO token on Solana is set to turn into one Anthropic share on May 27, 2027. Today it trades at about 67 cents for every dollar of the share. SpaceX's converts on Feb 2, 2027 and trades at about 83 cents.

Buying the token alone is a bet on the stock. If the share price drops before unlock, the discount goes with it. Unlock removes that bet. It buys the pre-IPO token on Jupiter and shorts the same number of shares on Phoenix in **one transaction**. Our own program checks the issuer's rules before the trade and both fills after it. If anything is off, the whole transaction reverts and your USDC never moves.

What's left is the gap, less fees and funding, paid out when the token converts.

## Why this, why now

**It runs on the data CoinGecko is putting out right now.** CoinGecko recently added pre-IPO assets and onchain wallet data. Unlock is built on exactly those: `/rwas` finds the pre-IPO assets, `/coins/{id}/market_chart` gives a year of prices on both sides of the gap, `/derivatives` lists every perp on the listed share, the onchain endpoints give pools and holders, and `/onchain/wallets/{a}/balances` finds tokens you already hold.

**Real people face this decision today.** About 19k wallets hold a real balance of these tokens, roughly $3.9M in total (the 112k holder count is mostly dust). Each of them is long the stock until unlock, whether or not they meant to be. Unlock gives them a way to keep the discount without the stock risk.

**It keeps getting more relevant.** CoinGecko already lists pre-IPO tokens for OpenAI, Kalshi, Polymarket and others. Each one becomes a new gap the day its company lists and a perp opens on it. Adding a market to Unlock is one config entry.

## How a lock works

One transaction, in this order:

| # | Instruction | What it does |
|---|---|---|
| 1 | `unlock::begin` | **Guard.** Reads the Token-2022 mint in the transaction: transfer fee (must be ≤ your limit), pause switch, scaled-UI multiplier (must match what you were quoted). Checks your token account isn't frozen. Snapshots your balances and your Phoenix position. Uses instruction introspection to make sure `commit` comes later in the same transaction. |
| 2 | Jupiter swap | USDC → pre-IPO token. |
| 3 | Phoenix market order | Short the listed share, fill-or-kill. |
| 4 | `unlock::commit` | **Verify.** Measures what you actually received (after the issuer's fee) and how much your Phoenix position changed. Reads Phoenix's mark price from its onchain asset map. Recomputes the gap and rejects it below your minimum. Rejects the trade if the short doesn't match the tokens within tolerance. Writes a `Lock` receipt account. |

Unwinding is the same shape in reverse (`begin(Unwind)` → sell → cover → `commit_unwind`) and records the proceeds on the receipt.

### Tested on a mainnet fork

`scripts/fork-test.ts` runs the full lock on a Surfpool fork of mainnet, with real Jupiter routes and the real Phoenix program:

```
plan: 1110 bytes, route Meteora DLMM, expect 0.5024 ANTHROPIC, short 0.5 ANT @ 116.69
sim ok, CU 308197
LOCK RECEIPT { pre: 0.0507 raw, shares: 0.5075, cost: 40, phoenixMark: 116.63, gap: '32.41%', shortLots: '50', issuerFee: '1%', multiplier: 10 }
```

The Guard rejections are tested too: a 0.5% fee limit fails with `FeeAboveLimit`, and a 40% minimum gap fails with `GapTooSmall`.

## The numbers, done right

- **Units.** The Anthropic token has a ×10 scaled-UI multiplier (SpaceX ×5). One token on screen is 10 raw units onchain. CoinGecko's onchain price is per raw unit, so the app reads UI prices from `/simple/price` and the program sizes everything from the live multiplier.
- **Issuer fee.** 1% on every transfer, so 1% on the way in and 1% at conversion. It was 5% earlier, which is why the Guard lets you cap it.
- **Funding.** The short pays or earns funding every hour. The app uses Phoenix's recent hourly average and shows its effect to unlock.
- **Implied odds.** The header shows the chance of the token *not* converting that today's price implies, after fees and discounting at 4.5% cash.

## Risks

The gap exists because the risks are real. Conversion depends on PreStocks delivering. Their attestations say they are not audits. The mint has a permanent delegate and freeze authority. The short needs margin on Phoenix, which is a gated exchange and doesn't serve US persons. All of this is on the landing page, not hidden.

## Run it

```bash
npm install
cp .env.example .env.local   # COINGECKO_API_KEY (Pro), SOLANA_RPC
npm run dev                  # landing at /, app at /app
```

### Demo on a mainnet fork (no money needed)

```bash
surfpool start --network mainnet --skip-signature-verification --no-tui --no-studio --no-deploy -y
npm run fork:setup     # deploys the program on the fork, creates both markets, funds the fork trader
npm run dev:fork       # the app, pointed at the fork
```

In fork mode, connect the "Fork trader". It's a public mainnet wallet that already has a Phoenix account; the fork skips signature checks, so the app can act as it. Lock and Unwind then run the real transactions (real Jupiter route, real Phoenix program, real token rules) against a copy of mainnet taken at the current slot. Before each trade the app re-pulls every account the transaction touches from mainnet and moves the fork's clock up to the mainnet slot.

Program: `programs/unlock` (Anchor 1.2). Build with `cargo build-sbf --tools-version v1.57`. Fork test: run `surfpool start --network mainnet --skip-signature-verification`, then `npm run test:fork -- anthropic 40`.

## Layout

```
programs/unlock/   Anchor program: guard.rs (Token-2022 rules), phoenix.rs (onchain reads), lib.rs
api/               cg.ts (CoinGecko Pro proxy, allow-listed), rpc.ts (RPC proxy)
app/src/lib/cg.ts  every CoinGecko call the app makes
app/src/chain/     transaction builders: lock, unwind, Jupiter + Phoenix legs
app/src/landing/   the 3D story (react-three-fiber)
app/src/product/   the trading screen
scripts/           fork test
```
