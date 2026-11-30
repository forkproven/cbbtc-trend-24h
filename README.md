[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/forkproven/cbbtc-trend-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/forkproven/cbbtc-trend-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

# cbBTC two-hour momentum rider

A trading bot for the make.fun "Race a BTC trading bot live for 24 hours"
(bars-replay/v1): it trades cbBTC/USDC on 1-minute bars with 1,000 USDC of
paper money, fills at the next bar's open, 4 bps fee + 2 bps slippage +
constant-product price impact.

## Strategy

This market is expensive to trade and slow to move: a full-size round trip
pays about 26 bps in fees, slippage and impact, while a one-minute close
moves only ~7 bps, and the dev window's baselines show both failure modes —
active strategies churned themselves negative on costs, and buy-and-hold
rode the window's down-legs as faithfully as its up-legs. What the price
does do is trend for hours at a time, in multi-hour legs of half a percent
to over a percent in both directions. This bot therefore trades only
established trends, measured over two hours:

- **Enter** with all the cash when the close is more than +30 bps above the
  close 120 bars earlier. The band sits just above one round trip's cost,
  so a move that cannot pay for its own entry never triggers one.
- **Exit** the whole position when the close is more than 30 bps below the
  close 120 bars earlier, and wait in cash for the next uptrend.
- **Otherwise hold.** Most bars change nothing, which is the point: on the
  dev window the bot trades 4 times, rides the two real up-legs and sits
  out both down-legs.

Dev-window grade (kit `grade-local`): net PnL **+16.34 USDC** (+14.72 USDC
even at 2× fees), 4 trades, max drawdown 1.1%, guardrails met. The
parameters sit in the middle of a plateau, not on a spike: every lookback
in 120–130 bars with entry/exit bands in 25–40 bps grades between +7 and
+17 USDC on the same window.

## Run it

```sh
node main.ts   # speaks agent-fun/bars-replay/v1 on stdin/stdout;
               # grade it with the kit: node cli/makefun.mjs grade-local --kit . --bot <this repo> --driver process
```

## Layout

- `main.ts` — the bot (Node 22, TypeScript through type stripping, stdlib only).
- `vendor/makefun-bars.ts` — the kit's bars-replay SDK shim, byte-identical.

The bot is deterministic: every decision is a function of the bars seen so
far — no clock, no randomness, no files — so the two graded executions of
the same window produce identical action logs.
