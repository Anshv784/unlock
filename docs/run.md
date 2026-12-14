# Run it

You need Node 20 or newer. The mainnet copy also needs [Surfpool](https://surfpool.run). You don't need a wallet, a keypair or the Solana CLI.

## The app, with paper locks

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open `http://localhost:5173`. Set these in `.env.local`:

| Variable | What it is |
|---|---|
| `COINGECKO_API_KEY` | A CoinGecko Pro API key. Required. |
| `SOLANA_RPC` | Any mainnet RPC. The public one works for trying it out. |

## Real transactions on a copy of mainnet

Surfpool copies mainnet accounts to your machine as they're needed. Your locks run through the real Jupiter and Phoenix programs, with no real money.

```bash
# in one terminal
surfpool start --network mainnet --skip-signature-verification --no-tui --no-studio --no-deploy -y

# in another
npm run fork:setup
npm run dev:fork
```

`fork:setup` installs the program, creates both markets and the lookup table, and gives the test wallet 2 SOL and 2,000 USDC. Run it again whenever you restart Surfpool.

Then, in the app:

1. Press **Connect wallet** and choose **Fork trader**.
2. Lock $40. The test wallet has about $56 of Phoenix collateral, so larger locks ask for more.
3. Press **Review**, then **Sign and lock**.
4. Find it under **Your locks** and press **Unwind**.

Fork trader is a public mainnet wallet that already has a Phoenix account. The copy skips signature checks, so the app can act as it. Before each trade the app fetches fresh copies of the accounts involved.

## The end-to-end test

With Surfpool running and `fork:setup` done:

```bash
npm run test:fork -- anthropic 40
npm run test:fork -- spacex 40
```

Results from Dec 13, 2026, $40 each:

| | Anthropic | SpaceX |
|---|---|---|
| Route | Meteora DLMM | Whirlpool → Raydium CLMM |
| Size | 834 bytes | 994 bytes |
| Compute | 314,170 units | 398,668 units |
| Gap quoted | 32.85% | 15.55% |
| Gap on the receipt | 32.86% | 15.56% |

To see the checks refuse a trade, set a limit it can't meet:

```bash
MAXFEE=50 npm run test:fork -- anthropic 40     # FeeAboveLimit
MINGAP=4000 npm run test:fork -- anthropic 40   # GapTooSmall
```

## Build the program

```bash
cargo build-sbf --tools-version v1.57
```

Run it from the repo root. A built copy is already in `scripts/unlock.so`, which is what `fork:setup` installs.

## Add a market

A market needs a pre-IPO token on Solana, a listed share and a Phoenix perp on that share.

1. Add an entry to `MARKETS` in `app/src/chain/markets.ts`. Each field is described there.
2. Run `npm run fork:setup` to create it on your copy.
3. Run the end-to-end test against it.

## Where things are

| Path | What's there |
|---|---|
| `programs/unlock/` | The Anchor program. `guard.rs` reads the token's rules, `phoenix.rs` reads Phoenix. |
| `app/src/chain/` | Builds the lock and unwind transactions, paper locks, the fork |
| `app/src/lib/` | CoinGecko calls, live prices, the formulas |
| `app/src/product/` | The trading screen |
| `app/src/landing/` | The landing page. `film/` is the 3D engine. |
| `api/` | The CoinGecko and RPC proxies |
| `docs/` | These pages. The site shows the same files at `/docs`. |
| `scripts/` | Fork setup and the end-to-end test |

## Common problems

| You see | Do this |
|---|---|
| `COINGECKO_API_KEY is not set` | Add it to `.env.local` and restart |
| Prices load but nothing can open on the fork | Run `npm run fork:setup` again. Restarting Surfpool clears it. |
| "Add $… collateral on Phoenix" | Lower the amount, or the collateral slider |
| "No route small enough to fit both legs" | Try again in a moment. Jupiter's routes change often. |
