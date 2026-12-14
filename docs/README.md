# Start here

Unlock buys a discounted pre-IPO token and shorts the share it's due to become, in one Solana transaction. What's left is the gap between the two prices.

![The Unlock app on Anthropic](app.png)

## The idea in a minute

Some pre-IPO tokens outlive the IPO. Anthropic is listed now, but its older PreStocks token is still locked. It's due to turn into one ANT share on May 27, 2027. Until then it trades well below the share.

You could buy the token and wait. If the share falls in the meantime, though, your discount falls with it.

So Unlock adds a second leg. It shorts the same number of shares on Phoenix. If the share drops, the short gains what the token loses. If the share climbs, the token gains what the short loses. Either way you keep roughly the gap you started with, as long as the token converts and the short stays open.

| If ANT ends at | Token alone | Token plus short |
|---|---|---|
| $60 | $73.51 | $147.68 |
| $120 (no change) | $147.02 | $146.91 |
| $180 | $220.52 | $146.14 |

That's $100 in at a token price of $80 and a share price of $120, after fees and before funding. [The numbers](numbers.md) works through every step.

## Try it in two minutes

1. Open the app. You don't need a wallet.
2. Pick Anthropic or SpaceX and type an amount.
3. Press **Check it on paper**. The app gets a live Jupiter quote, reads the token's rules from the chain and tests the short against Phoenix.
4. If every check passes, press **Lock it on paper**.
5. Your lock appears under **Your locks**, priced live. Press **Unwind** to see what closing it would pay, then close it.

Paper locks live in your browser. No money moves.

## What works today

| | Status |
|---|---|
| Paper locks on live mainnet prices | Works, no wallet needed |
| Real lock and unwind transactions | Work on a local copy of mainnet, see [Run it](run.md) |
| The Unlock program on mainnet | Not deployed yet |
| Security audit | Not done |
| Hedging tokens you already hold | In the program, not in the app |
| Converting the token on unlock day | Done with the issuer, outside Unlock |

## Where to go next

- [How a lock works](how-it-works.md): the transaction, step by step
- [The numbers](numbers.md): gap, fees, funding, collateral and liquidation
- [Risks](risks.md): what can cost you money
- [The program](program.md): instructions, accounts and errors
- [Data](data.md): where every price comes from
- [Run it](run.md): set it up on your machine
