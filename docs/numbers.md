# The numbers

Every figure in the app comes from a handful of formulas. This page walks through them with one example, using round prices.

**The example:** the share is at $120, the token is at $80, and unlock is 164 days away. You lock $100.

## The gap

```
gap = 1 − token price ÷ share price
    = 1 − 80 ÷ 120
    = 33.3%
```

This is the big number at the top of the app. The gap you lock is slightly lower, because it uses what you actually received:

```
tokens received = 100 ÷ 80, less the 1% issuer fee = 1.2375
worth in shares = 1.2375 × 120                     = $148.50
gap locked      = 1 − 100 ÷ 148.50                 = 32.7%
```

## What you make

| Step | Amount |
|---|---|
| Worth in shares today | $148.50 |
| Issuer fee on conversion, 1% | −$1.49 |
| Phoenix trading fees, 0.035% each way | −$0.10 |
| Your $100 back | −$100.00 |
| **Profit if it converts, before funding** | **$46.91** |

That 46.9% is on the $100. You also need collateral behind the short. At the default 75% that's $111.38 more, so the return on everything you put up is 22.2%. The ticket shows both.

Before you press review, the ticket works from market prices. Once there's a real quote, it switches to the prices you'd actually get. On a thin market the difference can be a few dollars on every $100.

## Funding

A short on Phoenix pays or earns funding every hour. The ticket shows two versions:

- **At the 7-day average.** This is the one used in the profit figure.
- **At today's rate**, when the short is paying more than 5% a year.

They can be far apart. Here's what a steady rate would do to the example:

| Yearly funding rate | Profit on $100 |
|---|---|
| The short earns 5% | $50.21 |
| Zero | $46.91 |
| The short pays 5% | $43.61 |
| The short pays 20% | $33.70 |

## Collateral and liquidation

If the share climbs, the short loses money and the token gains it. But the token sits in your wallet, not on Phoenix, so it can't cover the short. Only your Phoenix collateral can.

```
liquidation price = entry × (1 + collateral) ÷ (1 + maintenance margin)
```

Collateral is a share of the short's size. Unlock estimates the maintenance margin as half of what Phoenix's top leverage tier asks for: 2.5% on ANT and 3.3% on SPCX.

| Collateral | ANT can rise | SPCX can rise |
|---|---|---|
| 10% | 7% | 6% |
| 25% | 22% | 21% |
| 50% | 46% | 45% |
| **75%, the default** | **71%** | **69%** |
| 100% | 95% | 94% |
| 150% | 144% | 142% |

The ticket compares this with the biggest 30-day climb the share has made so far, and warns you if your collateral wouldn't have survived it.

Phoenix shares collateral between your positions. If you hold others there, they affect your liquidation price too, and Unlock shows a note instead of a number on that lock.

## The odds it won't convert

A discount this size says the market has doubts. The app turns it into a number: the chance of getting nothing that would make today's token price fair, after both fees and 4.5% yearly interest on cash.

```
odds = 1 − token price ÷ (share price × 0.99 × 0.99 × e^(−0.045 × years))
     = 30.6% in the example
```

It's a reading of the price, not a forecast. It treats conversion as all or nothing, and part of the discount is simply pay for waiting and for the hassle.

## Units

One Anthropic token on your screen is 10 raw units on the chain. SpaceX is 5. The multiplier is stored in the token's mint and the issuer can change it. Unlock reads it live, and the program stops if it moves between your quote and your trade.

Some tools show the price of a raw unit instead, so you may see Anthropic at 10 times the price elsewhere.
