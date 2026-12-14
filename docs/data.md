# Data

CoinGecko finds the gap and gives it a history. Phoenix and Jupiter supply the live edge and the trades.

## What each source does

| Source | Used for | How often |
|---|---|---|
| CoinGecko | Both prices, their history, pools, trades, holders, rival venues, your holdings | 10 seconds to 10 minutes, by endpoint |
| Phoenix stream | The share's live price, funding, open interest | As it changes |
| Jupiter price | The token's live price | Every 2.5 seconds |
| Jupiter quote | The price you'd actually trade at | When you review |
| Solana | The token's rules, your balances, your receipts | 8 to 60 seconds |

## When sources disagree

Jupiter's price is the last swap. One odd trade in a thin pool can throw it off. We saw it sit about 9% too high for over 30 seconds while the market hadn't moved.

So the app checks it against CoinGecko. If the two are more than 1.5% apart, it shows CoinGecko's price. Your trade never depends on either: it uses a live quote, and the program checks the gap again on the chain.

## CoinGecko endpoints

| Endpoint | What it decides |
|---|---|
| `/simple/price` | The token and the share side by side: the live gap |
| `/coins/{id}/market_chart` | The gap over time, the change in token supply, and the share's biggest 30-day climb, which is compared with your liquidation price |
| `/rwas/{id}/tickers` | The token's price on each exchange |
| `/derivatives`, `/derivatives/exchanges/{id}` | Every perp on the share, with price, funding and open interest |
| `/onchain/simple/networks/solana/token_price/{t}` | Onchain trading volume |
| `/onchain/networks/solana/tokens/{t}/pools` | Pool depth, which limits how much you can lock |
| `/onchain/networks/solana/tokens/{t}/trades` | The latest trades |
| `/onchain/networks/solana/tokens/{t}/info` | Holder count |
| `/onchain/wallets/{a}/balances` | Pre-IPO tokens already in your wallet |

Every call is in `app/src/lib/cg.ts`. The app lists the ones it has used under its **Data** tab.

### Two things to know if you use this data

- **Units.** For tokens with a multiplier, CoinGecko's onchain prices and wallet amounts are per raw unit. The dollar values are right. For the price people see, use `/simple/price`.
- **Holder counts.** The Anthropic token shows about 112,000 holders. On Dec 11, 2026 we counted every account: about 19,000 held $1 or more. The rest is dust.

## The proxies

The browser never sees an API key. Two small functions stand in between:

- `api/cg.ts` forwards an allowlist of read-only CoinGecko endpoints and caches the answers, so a thousand visitors don't mean a thousand calls.
- `api/rpc.ts` forwards an allowlist of Solana RPC methods.
