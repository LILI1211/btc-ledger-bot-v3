[![make.fun](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/LILI1211/btc-ledger-bot-v3/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/LILI1211/btc-ledger-bot-v3/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger Bot v3

Built for the make.fun bounty "BTC Ledger: Trade 3 Assets, Keep the Most BTC"
(https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4,
$50, deadline 2026-12-11 12:00 UTC).

One trade per 72-hour window: buy 20% of the strongest asset (ETH, SOL or
RAY vs BTC) on a pullback inside an 8-hour uptrend — up over 8h, dipped
over 4h, turning up on the last step — then sell it at the first 0.2%
pullback from its peak since entry, banking the bounce instead of chasing
the breakout top. A 1.5% portfolio drawdown brake is the safety net. A
late-window fallback (step 220+) guarantees at least one filled trade, so
the entry always stays prize-eligible. No re-entry, no churn.

Score is final BTC × (1 − worst drawdown), so a round trip costs twice:
once in the final balance and once in the drawdown. Honest numbers over 8
tested 72-hour windows (6 tuning + 2 validation, never used for selection):
mean score 0.9971, worst window 0.9950, trades in all 8 windows
(v2: mean 0.9960, worst 0.9912; v1: mean 0.9885, worst 0.9682). It still
does not beat simply holding BTC (1.0000) on average — no tested strategy
does — but it is a real, robust improvement over v2, and the only version
so far that scores above 1.0000 on the practice window (1.0001).

See [STRATEGY.md](STRATEGY.md) for the full reasoning, what was borrowed
from the leaderboard leaders, what was tried and dropped, and the honest
per-window numbers.

## Run

```sh
node main.ts   # Node 22, standard library only, no network
```

The bot reads one candle line per asset on stdin and answers each with
exactly one decision line on stdout, then exits at end of input. See
`STRATEGY.md` and the header comment in `main.ts` for the protocol.
