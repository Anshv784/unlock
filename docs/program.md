# The program

An Anchor program that sits on both sides of your trades and checks them. It never holds funds.

| | |
|---|---|
| Address | `AYuhA265tXjxEz7ruTdqhyUiacivny7Xx34McGG3ZYBs` |
| Mainnet | Not deployed yet |
| Source | `programs/unlock/src` |
| IDL | `app/src/idl/unlock.json` |

## Instructions

| Instruction | Who signs | What it does |
|---|---|---|
| `begin` | You | Checks the token's rules, takes a snapshot, requires a commit later in the transaction |
| `commit` | You | Measures both trades, enforces your limits, writes the `Lock` receipt |
| `commit_unwind` | You | Records what closing the lock paid |
| `init_market` | Admin | Adds a token and the Phoenix market it's hedged on |
| `update_market` | Admin | Changes a market's terms, such as the unlock date |

`begin` and `commit` mean nothing apart. `begin` reads the instructions sysvar and fails with `MissingCommit` unless a commit signed by the same wallet comes later.

### `begin`

| Argument | Type | Meaning |
|---|---|---|
| `mode` | `Open`, `HedgeHeld` or `Unwind` | Open a lock, short against tokens you already hold, or close |
| `max_fee_bps` | `u16` | Highest transfer fee you accept |
| `multiplier_e9` | `u64` | Units per token you were quoted, times 1e9 |

### `commit`

| Argument | Type | Meaning |
|---|---|---|
| `lock_id` | `u64` | Any number you haven't used. The app uses the time in milliseconds. |
| `min_gap_bps` | `u16` | Smallest gap you accept |
| `hedge_tolerance_bps` | `u16` | How far the short may differ from the tokens. The app sends 600. |

`commit_unwind` takes no arguments.

## Accounts

| Account | Seeds | Lives |
|---|---|---|
| `Market` | `"market"`, token mint | Permanently, one per token |
| `Pending` | `"pending"`, wallet | Only inside the transaction. Created by `begin`, closed by the commit. |
| `Lock` | `"lock"`, wallet, `lock_id` | Permanently. This is your receipt. |

### What's on the receipt

| Field | Meaning |
|---|---|
| `pre_raw` | Tokens received in raw units, after the issuer's fee |
| `shares_e9` | The same in shares, times 1e9 |
| `cost_usdc` | USDC paid, 6 decimals |
| `ref_price_micro` | Phoenix mark price when it opened, 6 decimals |
| `gap_bps` | The gap you locked |
| `short_lots` | Size of the short in Phoenix lots |
| `rules` | The fee, pause and units the program saw |
| `opened_at`, `unlock_ts`, `closed_at` | Unix times. `closed_at` is 0 while open. |
| `proceeds_usdc`, `hedge_pnl` | What closing paid. Includes fees and funding on the short. |

The gap on the receipt is measured against Phoenix's mark price, not the exact price your short filled at. The two can differ by up to the 1% slippage limit.

On an unwind, the program checks that some of the short was bought back and records the result. It doesn't check that the size matches the lock. The app always closes the full amount.

## What it reads from other programs

**The token's mint.** Three Token-2022 extensions: transfer fee, pause and scaled UI amount. It reads them in `begin`, and again in `commit` in case something changed in between.

**Phoenix.** The mark price, your position and your collateral, straight from Phoenix's accounts by byte offset. Every read checks the owner program, the size and the market symbol first. If Phoenix changes its layout, locks fail rather than use a wrong price.

## Errors

| Code | Name | Meaning |
|---|---|---|
| 6000 | `FeeAboveLimit` | The issuer's transfer fee is above your limit |
| 6001 | `IssuerPaused` | The issuer has paused the token |
| 6002 | `UnitsChanged` | The units per token changed since your quote |
| 6003 | `AccountFrozen` | Your token account is frozen |
| 6004 | `GapTooSmall` | The gap is below your minimum |
| 6005 | `HedgeMismatch` | The short doesn't match the tokens |
| 6006 | `StalePrice` | Phoenix's price is too old |
| 6007 | `BadPhoenixAccount` | Not a Phoenix account, or its layout changed |
| 6008 | `NotYourPhoenixAccount` | The Phoenix account belongs to someone else |
| 6009 | `WrongPhoenixMarket` | Wrong Phoenix market for this token |
| 6010 | `MissingCommit` | `begin` without a commit after it |
| 6011 | `WrongTokenAccount` | Wrong token account |
| 6012 | `NothingTraded` | No tokens bought, or no short opened or closed |
| 6013 | `LockClosed` | This lock is already closed |
| 6014 | `BadArgs` | Invalid arguments |
| 6015 | `Overflow` | A number was out of range |

## Fitting in one transaction

Solana caps a transaction at 1,232 bytes, and a Jupiter route plus a Phoenix order is most of that. Unlock keeps the accounts every lock shares in an address lookup table, which takes an Anthropic lock from 1,110 to 834 bytes.

If a route is still too big, the app asks Jupiter for a smaller one, up to eight times. Smaller routes can cost a little on price. The gap check still applies.
