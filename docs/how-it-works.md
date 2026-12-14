# How a lock works

A lock is one transaction that buys the token, opens the short and checks both. If any part fails, all of it is undone.

![The four steps of a lock transaction](img/lock.svg)

## Why it has to be one transaction

Say you bought the token first and sent the short a few seconds later. If the short failed, you'd be holding the bet you were trying to avoid. On Solana both trades can sit in one transaction, so you either get both or keep your USDC.

## The four steps

### 1. Begin: check the issuer's rules

The pre-IPO tokens are Token-2022 tokens, and their issuer can change how they behave. Before any money moves, the program reads the token's mint and stops if:

- the issuer's transfer fee is above the limit you set
- transfers are paused
- the units per token changed since your quote
- your token account is frozen

It then records your balances and your Phoenix position. It also looks ahead in the transaction to make sure the final check is there, so nobody can run the first half alone.

### 2. Buy the token

Jupiter swaps your USDC for the pre-IPO token, with at most 1.5% slippage.

### 3. Short the share

Phoenix sells the same number of shares short. The order has to fill completely, within 1% of the mark price, or the transaction fails.

### 4. Commit: check what really happened

The program doesn't trust the quote. It measures the change in your balances and your Phoenix position, then stops if:

- the gap you got is below your minimum
- the short and the tokens differ by more than 6%, which leaves room for Phoenix's lot size
- Phoenix's mark price is more than 150 slots old, about a minute

If everything passes, it writes a receipt to the chain: what you paid, what you got, what you shorted and the gap.

## Before you sign

The app builds the full transaction and simulates it first. The review shows the result, the gap at your size, the price impact and the route. If you wait more than 15 seconds before signing, it gets a fresh quote.

## Closing early

You don't have to wait for unlock day. **Unwind** does the same thing in reverse: it sells the token, buys back the short and records what you got on the receipt. You see the price before you sign.

The issuer checks don't apply on the way out, so a fee change can't trap you in Unlock. If the issuer pauses or freezes the token itself, though, nobody can sell it, with or without Unlock.

Closing early usually costs money right after opening, because you pay the spread and the issuer's fee again. It pays when the gap has narrowed since you locked.

## On unlock day

1. Convert the token with its issuer, PreStocks. This happens on their side, not in Unlock.
2. Sell the share you receive, or keep it.
3. Close the short on Phoenix.

Do 2 and 3 close together. Between them you're exposed to the share price.

## Paper locks

A paper lock uses the same live quote and the same limits. The short is simulated against Phoenix on mainnet to see if it would fill at your size. The result is saved in your browser instead of on the chain.

Paper locks don't count funding, and the app warns you if the short would have been liquidated rather than closing it for you.
