# Risks

The gap is there because the risks are real. Unlock removes one of them, the share price. These are the ones it leaves.

| Risk | What happens | What Unlock does |
|---|---|---|
| The token never converts | The token can fall to nothing while the short stays open. This is the big one. | Shows the odds today's price implies |
| The share climbs too far | Phoenix liquidates the short. You keep the token but lose the collateral, and the lock is gone. | Shows the liquidation price before you open |
| Funding turns against you | The short pays more each hour than you planned for | Shows the 7-day average and today's rate |
| The issuer changes the rules | They can raise the fee, pause transfers, freeze accounts or move tokens | Checks the fee, the pause, the units and your account when you lock. It can't stop a change later. |
| The unlock date moves | Your money is tied up longer and funding keeps running | Nothing. The date comes from the issuer's terms. |
| The pools are thin | A large lock moves the price against you | Shows the price impact and cancels if the gap falls below your minimum |
| A bug | The program, Jupiter, Phoenix or the token itself could fail | The program never holds your funds. It has not been audited. |

## What the issuer can do

PreStocks controls the token's mint. It can freeze an account, pause all transfers, change the transfer fee and, as permanent delegate, move tokens out of any wallet. The transfer fee has already changed once, from 5% to 1%. Their attestations say they are not audits.

You're trusting them to deliver the shares. Unlock can't change that.

## What Unlock can do

Unlock's program has no way to move your tokens. The swap and the short are separate instructions that you sign, and the program only reads balances and writes a receipt.

Each market has an admin who can update its terms, such as the unlock date. That can't touch your funds or change a receipt you already have.

## Who can use it

Phoenix doesn't serve US persons and needs an account. Check the rules where you live.

This isn't investment advice.
