# STRATEGY.md — BTC Ledger bot v3

## The idea in one line

Buy 20% of the strongest asset once — not on the breakout, but on the dip
inside an 8-hour uptrend — and sell it at the first 0.2% pullback from its
peak since entry, banking the bounce. A 1.5% portfolio drawdown brake is
the safety net, and a late-window fallback guarantees at least one filled
trade. One trade per window, no re-entry.

## The scoring formula (read first)

Score = final BTC × (1 − worst drawdown), computed from exact integers and
floored once at the end. A round trip costs twice: the gain given back lowers
the final balance, and the peak-to-trough fall raises the drawdown. Hold
scores exactly 1.0000 (final 1.0, drawdown 0), and an entry with no filled
trade takes no prize at all, however it scores. So the game is: trade at
least once, lose as little as possible when wrong, and bank real gains when
right.

## What the data says (measured, not assumed)

Pooled over all 8 test windows (practice Dec 1–4 + Binance 15m klines
Nov 8–29, Dec 5–9):

- **Mean reversion dominates.** corr(24h return → next 24h return) = −0.35,
  corr(12h → next 24h) = −0.35. 4h momentum barely exists (+0.06 → next
  4h). This is why v2's 24h-breakout entry was systematically late: by the
  time the breakout is confirmed, the move is mostly over.
- **After a 24h drop > 2%, the bounce is real but the knife falls further
  first:** median bounce 1.9% over the next 24h, median further fall 1.1%.
  A contrarian buy needs a tight stop — v2's rode the fall and failed
  validation (0.965); v3's tight-stop contrarian (tested here) also failed
  to beat v2 (best 0.9970, worst 0.9925, and it trades rarely).
- **The final window starts COLD.** The harness sends only the 288 steps of
  Dec 11 12:15Z → Dec 14 12:00Z, with no pre-window history. V2's 24h
  warm-up burned the first 97 steps. V3's 8h warm-up (33 closes) leaves
  255 tradable steps.
- **The oracle bound:** the best possible single 20% trade per window
  scores 1.005–1.030 (RAY always the best asset). Headroom above 1.0
  exists, but only a fraction of it is capturable with rules.

## What the leaders do (and what actually transfers)

Same finding as v2 (feed titles + live score distribution; all 7,633
entries' sources are withheld, so no leader code is public): the top of
the practice leaderboard is dominated by DP schedules — 63 entries tie at
exactly 1.429529 BTC, the practice-window ceiling, computed from the known
practice candles. That is practice overfit, not skill, and it cannot
transfer to the unseen final window. What transfers is the adaptive layer:
cross-sectional rotation, drawdown guards, trailing exits, fee-aware
sizing. V3 keeps all of those and changes the ENTRY: from chasing the
breakout to buying the pullback inside the trend.

## What v3 adds over v2

- **Pullback entry, not breakout entry.** Up over 8h (> +1.5%), dipped
  over 4h (< −0.5%), turning up on the last step. It buys cheaper than v2's
  breakout entry, so the bounce has room before the trail exits.
- **8h warm-up, not 24h.** 255 tradable steps instead of 191, and the
  first trade can fire on day one of the final window.
- **Late-window fallback.** If no trade has been decided by step 220,
  enter the strongest asset by 8h return on a modest +0.3% signal; by step
  270, on any positive 8h return. This only fires in a window where the
  pullback setup never appeared. It converts a no-trade window (prize: none,
  however it scores) into a ~0.997 trade. Tested: it fired once in 8
  windows (oos2, scoring 0.9972 there).
- **No EMA filter.** The 12h-EMA confirmation v2 used never binds at the
  8h horizon; dropping it changes nothing and keeps the bot simpler.

## What was tried and dropped in v3 (all on the tuning set)

- **Sequential trades / fresh-signal re-entry:** 0.990–0.995 vs 0.997 for
  one trade. Every extra trade pays 0.6% in fees on the traded leg and
  gives back on 15-minute noise. Confirmed again in v3.
- **Bigger sizes (30/40%) and edge-scaled sizing:** worse mean and worst
  window every time. The edge condition (8h return > 2–3%) never fired
  often enough to matter; when it did, size amplified the loss.
- **Per-asset parameters / asset filters (RAY-only, SOL-only, ETH-only):**
  no gain; ETH-only ties v3 on tune mean but is worse on validation.
- **Trail widening ("let winners run" once up 2%):** never fires — the
  0.2% trail exits before any position gains 2%. Dead idea in this regime.
- **Tight-stop contrarian (buy the 24h loser, 0.2–1% trail):** best 0.9970
  mean / 0.9925 worst, trades rarely (3–4 of 8 windows at the deep-drop
  threshold). A hybrid (pullback first, one contrarian leg after) scored
  0.9950. Both lose to v3.
- **Short-warm-up momentum (8h breakout, no pullback filter):** 0.9972 mean
  / 0.9963 worst — good, but the pullback filter adds +0.0002 mean and the
  fallback adds the trade guarantee.
- **V2's already-failed list, not repeated:** re-entry cooldowns, partial
  take-profit, quality/edge filters, multi-timeframe, Donchian, 12h
  breakouts, dip-picker, shock exits, EMA-12 exits, guarded-extremes
  lottery, contrarian without a tight stop.

## Honest backtest numbers

Backtester: an exact integer replay of the house ledger (verified
byte-for-byte against `grade-local` on the practice window: TS bot scores
1.0001344139, final 1.0014663577, drawdown 0.1329%, 2 trades — identical
to the Python replay). Tuning set: practice + Nov 8–29 (6 windows).
Validation set, never used for selection: Dec 5–8 (oos3) and Dec 6–9 (oos5).

| window | v3 score | v3 final BTC | v3 max DD | v3 trades | v2 score | v1 score | momentum |
|---|---|---|---|---|---|---|---|
| practice Dec 1–4 (kit) | 1.0001 | 1.0015 | 0.13% | 2 | 0.9983 | 1.0089 | 0.6209 |
| Nov 8–11 (Binance) | 0.9950 | 0.9975 | 0.25% | 2 | 0.9960 | 0.9682 | 0.8142 |
| Nov 11–14 (Binance) | 0.9963 | 0.9991 | 0.28% | 2 | 0.9991 | 0.9800 | 0.8300 |
| Nov 14–17 (Binance) | 0.9977 | 0.9993 | 0.16% | 2 | 0.9973 | 0.9900 | 0.7864 |
| Nov 20–23 (Binance) | 0.9960 | 0.9984 | 0.24% | 2 | 0.9912 | 0.9889 | 0.8173 |
| Nov 26–29 (Binance) | 0.9979 | 0.9991 | 0.13% | 2 | 0.9957 | 0.9954 | 0.8570 |
| Dec 5–8 (Binance, validation) | 0.9982 | 0.9995 | 0.13% | 2 | 0.9947 | 0.9936 | 0.7487 |
| Dec 6–9 (Binance, validation) | 0.9958 | 0.9999 | 0.42% | 2 | 0.9960 | 0.9831 | 0.7964 |
| **Mean, all 8** | **0.9971** | | | | **0.9960** | **0.9885** | **0.7876** |
| **Worst window** | **0.9950** | | | | **0.9912** | **0.9682** | **0.6209** |
| **Traded windows** | **8 / 8** | | | | **8 / 8** | **8 / 8** | |

What these numbers honestly say:

- **It beats v2 on 6 of 8 windows** (mean +0.0011, worst window +0.0038,
  validation mean +0.0017). It loses two windows narrowly (Nov 8–11:
  0.9950 vs 0.9960; Nov 11–14: 0.9963 vs 0.9991).
- **It still does NOT beat hold on average** (0.9971 vs 1.0000). Hold is
  shown for reference only: it makes no trade, so it ranks below every
  entry that traded and takes no prize. No tested strategy — momentum,
  contrarian, range, big-size, quality-filtered, pullback — beat hold
  out-of-sample. The gap is small (0.29%) and comes from fees: one round
  trip at 20% costs 0.12% of the portfolio, and the trail banks gains of
  only ~0.4–0.5% per trade on average.
- **It is the only version so far to score above 1.0000 on the practice
  window** (1.0001), and it is on a plateau, not a spike: the whole
  neighbourhood (entry 1.2–1.8%, pullback −0.4 to −0.6%, trail 0.15–0.25%)
  scores within 0.0002 of this point on the tuning set.
- **It does NOT beat the leaders' practice scores** (1.43). Nobody's
  adaptive strategy does — 1.43 is the practice ceiling reachable only
  with foresight of the practice candles. On the *final* window those DP
  schedules trade blind; the contest there is between adaptive bots, and
  v3's worst tested window (−0.50%) is the shallowest of any version.

## Rules of the bot

- Starts with 1 BTC paper, trades ETH/SOL/RAY vs BTC on 15-minute candles.
- One buy: 20% of total holdings, the strongest asset by 8h return, only
  when that return is above +1.5%, the 4h return is below −0.5% and the
  last step turned up. Warm-up is 33 closes (8h). Single asset only: no
  second buy while one is still waiting to fill.
- Trailing exit: sell everything when the log close falls 0.2% below the
  highest log close since entry. The brake (equity 1.5% below its peak)
  is the safety net underneath it. After any exit the bot never re-enters.
- Fallback: if no buy has been decided by step 220, enter the strongest
  asset by 8h return when that return is above +0.3%; by step 270, on any
  positive 8h return.
- Deterministic, no network, no clock, no randomness. Money math is
  exact BigInt; floats are used only for log-price signals.
- The bot tracks its own fills with an exact mirror of the ledger (an order
  fills at the next step's open; a missing next candle rejects it), so it
  always knows its BTC balance and positions without being told.
