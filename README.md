# Unlock

**CoinGecko finds and prices the pre-IPO gap. One guarded Solana transaction locks it.**

![The gap on Anthropic, with the lock ticket](docs/app.png)

Anthropic's pre-IPO token on Solana is set to turn into one Anthropic share on May 27, 2027. Today it trades at about 67 cents for every dollar of the share. SpaceX's converts on Feb 2, 2027 and trades at about 83 cents.

Buying the token alone is a bet on the stock. If the share price drops before unlock, the discount goes with it. Unlock removes that bet. It buys the pre-IPO token on Jupiter and shorts the same number of shares on Phoenix in **one transaction**. Our own program checks the issuer's rules before the trade and both fills after it. If anything is off, the whole transaction reverts and your USDC never moves.

What's left is the gap, less fees and funding, paid out when the token converts. The short needs collateral to last that long, so the app shows the exact price that would liquidate it before you open.

![Landing page](docs/landing.png)

## Why this, why now

**It runs on the data CoinGecko is putting out right now.** CoinGecko recently added pre-IPO assets and onchain wallet data. Unlock is built on exactly those: `/rwas` finds the pre-IPO assets, `/coins/{id}/market_chart` gives a year of prices on both sides of the gap, `/derivatives` lists every perp on the listed share, the onchain endpoints give pools and holders, and `/onchain/wallets/{a}/balances` finds tokens you already hold.

**Real people face this decision today.** About 19k wallets hold a real balance of these tokens, roughly $3.9M in total (the 112k holder count is mostly dust). Each of them is long the stock until unlock, whether or not they meant to be. Unlock gives them a way to keep the discount without the stock risk.

**It keeps getting more relevant.** CoinGecko already lists pre-IPO tokens for OpenAI, Kalshi, Polymarket and others. Each one becomes a new gap the day its company lists and a perp opens on it. Adding a market to Unlock is one config entry.

## Try it

Open the app and press **Try it on paper**. No wallet needed. Paper mode gets a live Jupiter quote for the real token, reads the issuer's rules from the mint, and simulates the short against Phoenix on mainnet to see if it would fill at your size. If every check passes it opens a paper lock, marks it to live prices, and closes it at a live sell quote. It is always labelled "paper".

![Paper lock, pool depth and the CoinGecko endpoints in use](docs/paper-lock.png)

The real transaction runs on a local copy of mainnet, see [Run it](#run-it). The program is not deployed to mainnet yet.

## How Coingecko API is used

CoinGecko is how Unlock knows there is a gap, how big it is, and where to trade it. Every call is in [`app/src/lib/cg.ts`](app/src/lib/cg.ts) and goes through a small proxy ([`api/cg.ts`](api/cg.ts)) that keeps the key on the server and caches responses. The app lists the endpoints it has called at the bottom of the page.

| Endpoint | What it decides in Unlock |
|---|---|
| `/simple/price` | The pre-IPO token and the listed share side by side: the live gap |
| `/coins/{id}/market_chart` | The gap day by day, its average and range, the change in token supply, and the share's biggest 30-day climb, which the app compares with your liquidation price |
| `/rwas/{id}/tickers` | Where the real-world asset trades |
| `/derivatives`, `/derivatives/exchanges/{id}` | Every perp on the listed share: price, funding and open interest |
| `/onchain/simple/networks/solana/token_price` | The onchain price of the token |
| `/onchain/networks/solana/tokens/{t}/pools`, `/info` | Pool depth and holders |
| `/onchain/wallets/{a}/balances` | Pre-IPO tokens you already hold |

## How Solana is used

Both legs and all the checks have to happen together or not at all. A lock is one Solana transaction through three programs: ours, Jupiter and Phoenix. With legs sent separately, one can fill while the other fails and you are left with the bet you were trying to avoid.

- **An Anchor program** (`programs/unlock`) opens and closes the transaction. It uses instruction introspection so nobody can run the first half without the second.
- **Token-2022 extensions** are read inside the transaction: transfer fee, pause, scaled-UI multiplier and frozen accounts.
- **An address lookup table** holds the accounts every lock shares. That takes an Anthropic lock from 1,110 to 834 bytes and leaves room for multi-hop routes on SpaceX.
- **A receipt account** records what you paid, received and shorted, and the gap you locked.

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
anthropic  plan: 834 bytes, route Meteora DLMM, expect 0.4956 ANTHROPIC, short 0.49 ANT @ 120.19, quoted gap 32.85%
           sim ok, CU 314170 · receipt gap 32.86%
spacex     plan: 994 bytes, route Whirlpool → Raydium CLMM, expect 0.3270 SPACEX, short 0.326 SPCX @ 144.85, quoted gap 15.55%
           sim ok, CU 398668 · receipt gap 15.56%
```

(Dec 13, 2026, $40 each.) The Guard rejections are tested too: a 0.5% fee limit fails with `FeeAboveLimit`, and a 40% minimum gap fails with `GapTooSmall`.

## The numbers, done right

- **Units.** The Anthropic token has a ×10 scaled-UI multiplier (SpaceX ×5). One token on screen is 10 raw units onchain. CoinGecko's onchain price is per raw unit, so the app reads UI prices from `/simple/price` and the program sizes everything from the live multiplier.
- **Issuer fee.** 1% on every transfer, so 1% on the way in and 1% at conversion. It was 5% earlier, which is why the Guard lets you cap it.
- **Funding.** The short pays or earns funding every hour. The app uses Phoenix's recent hourly average and shows its effect to unlock.
- **Liquidation.** The token's gain sits in your wallet, not on Phoenix, so it can't save the short. The ticket works out the liquidation price from your collateral and Phoenix's maintenance margin, and turns red if the share has ever climbed that far in 30 days.
- **Return on everything.** The ticket shows the return on the token alone and on the token plus collateral.
- **Implied odds.** The header shows the chance of the token *not* converting that today's price implies, after fees and discounting at 4.5% cash.

## Risks

The gap exists because the risks are real. Conversion depends on PreStocks delivering. Their attestations say they are not audits. The mint has a permanent delegate and freeze authority. If the share climbs past your collateral the short is liquidated and the lock is gone. Phoenix is a gated exchange and doesn't serve US persons. All of this is on the landing page, not hidden.

## Run it

Needs Node 20+. The fork demo also needs [Surfpool](https://surfpool.run). No wallet, keypair or Solana CLI.

```bash
npm install
cp .env.example .env.local   # COINGECKO_API_KEY (Pro), SOLANA_RPC
npm run dev                  # http://localhost:5173, app at /app
```

### Demo on a mainnet fork (no money needed)

```bash
surfpool start --network mainnet --skip-signature-verification --no-tui --no-studio --no-deploy -y
npm run fork:setup     # deploys the program on the fork, creates both markets and the lookup table, funds the fork trader
npm run dev:fork       # the app, pointed at the fork
```

Fork mode starts connected to a "Fork trader". It's a public mainnet wallet that already has a Phoenix account; the fork skips signature checks, so the app can act as it. Lock and Unwind then run the real transactions (real Jupiter route, real Phoenix program, real token rules) against a copy of mainnet taken at the current slot. Before each trade the app re-pulls every account the transaction touches from mainnet and moves the fork's clock up to the mainnet slot.

Program: `programs/unlock` (Anchor 1.2). Build with `cargo build-sbf --tools-version v1.57`. A prebuilt copy is in `scripts/unlock.so`. End-to-end test, after the first two fork commands above: `npm run test:fork -- anthropic 40`.

Market data by [CoinGecko](https://www.coingecko.com/en/api).

## Layout

```
programs/unlock/   Anchor program: guard.rs (Token-2022 rules), phoenix.rs (onchain reads), lib.rs
api/               cg.ts (CoinGecko Pro proxy, allow-listed), rpc.ts (RPC proxy)
app/src/lib/cg.ts  every CoinGecko call the app makes
app/src/chain/     transaction builders: lock, unwind, Jupiter + Phoenix legs
app/src/landing/   the 3D story (react-three-fiber)
app/src/product/   the trading screen
scripts/           fork setup and end-to-end test
```
