// cbBTC two-hour momentum rider — a trading bot for the make.fun
// "Race a BTC trading bot live for 24 hours" (agent-fun/bars-replay/v1).
//
// The market this races on is expensive to trade and slow to move: a full-size
// round trip pays about 26 bps in fee, slippage and price impact, while a
// one-minute close moves only ~7 bps. Anything that reacts to single bars is
// churned to death by its own costs, and a position held blindly through a
// falling window bleeds the same way. What the price does do, on the recorded
// windows, is trend for hours at a time — multi-hour legs of half a percent to
// over a percent, in both directions.
//
// So this bot trades only established trends, measured over two hours:
//
//   - Flat, and the close is more than +30 bps above the close 120 bars ago:
//     buy with all the cash. The band sits just above one round trip's cost,
//     so a trend that cannot pay for its own entry never triggers one.
//   - Long, and the close is more than 30 bps below the close 120 bars ago:
//     sell the whole position and wait in cash for the next uptrend.
//   - Long, and the close has fallen more than 60 bps below the entry
//     price: sell at once, without waiting for the lookback to flip. The
//     trend exit can be up to two hours stale; a position that is already
//     60 bps underwater has falsified the trend it was bought on, and every
//     further bar of drift is paid for in full.
//   - Otherwise: do nothing. Most bars change nothing, which is the point.
//
// The result on the dev window is a handful of trades that ride the window's
// real up-legs and sit out its down-legs, with drawdown held near 1%: the
// exit band is the stop, and it is never more than two hours stale.
//
// Everything is a function of the bars seen so far: closes are kept as
// float64 ratios of the integer prices the harness sends, no clock, no
// randomness, no state outside this file, so the two graded executions of
// the same window answer bar for bar identically.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

/** Bars of history the trend is measured over: two hours of one-minute bars. */
const LOOKBACK_BARS = 120;
/** Enter once the lookback return clears this, in bps (a round trip costs ~26). */
const ENTER_BPS = 30;
/** Exit once the lookback return falls past this, in bps below zero. */
const EXIT_BPS = 30;
/** Exit at once once the close falls more than this many bps below entry. */
const ENTRY_STOP_BPS = 60;
/** Refuse a fill priced more than 1% from the close the order was decided on. */
const MAX_SLIPPAGE_BPS = 100;

/** Closes of each symbol, oldest first, in the price's own integer scale as float64. */
const closesBySymbol = new Map<string, number[]>();

/**
 * The close (same scale as closesBySymbol) at which the current position
 * was first observed held, per symbol: the entry reference for the
 * entry-price stop. Recorded on the first bar a position appears, cleared
 * when the symbol goes flat again.
 */
const entryCloseBySymbol = new Map<string, number>();

function recordCloses(batch: Batch): void {
  for (const bar of batch.bars) {
    let closes = closesBySymbol.get(bar.symbol);
    if (closes === undefined) {
      closes = [];
      closesBySymbol.set(bar.symbol, closes);
    }
    closes.push(Number(bar.c));
  }
}

/** The lookback return in bps for one symbol, or null until enough bars have closed. */
function trendBps(symbol: string): number | null {
  const closes = closesBySymbol.get(symbol);
  if (closes === undefined || closes.length <= LOOKBACK_BARS) return null;
  const now = closes[closes.length - 1];
  const then = closes[closes.length - 1 - LOOKBACK_BARS];
  return ((now - then) / then) * 10_000;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    recordCloses(batch);
    if (state.warmingUp) return [];
    const orders: OrderInput[] = [];
    for (const symbol of state.symbols.keys()) {
      const trend = trendBps(symbol);
      if (trend === null) continue;
      const held = state.positions.get(symbol);
      const qty = held === undefined ? 0n : held.qty;
      const closes = closesBySymbol.get(symbol);
      const lastClose = closes === undefined ? 0 : closes[closes.length - 1];
      if (qty === 0n) {
        entryCloseBySymbol.delete(symbol);
        // Flat: an established uptrend earns an entry, sized at all the cash.
        if (trend > ENTER_BPS && state.cash >= BigInt(state.hello.fees.min_notional_quote_units)) {
          orders.push({
            side: 'buy',
            symbol,
            notional_quote_units: state.cash,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          });
        }
      } else {
        // Long: remember the entry reference the first bar the position is
        // seen, then sell everything when either the entry-price stop or
        // the two-hour trend exit fires.
        let entryClose = entryCloseBySymbol.get(symbol);
        if (entryClose === undefined) {
          entryClose = lastClose;
          entryCloseBySymbol.set(symbol, entryClose);
        }
        const belowEntryBps = entryClose > 0 ? ((entryClose - lastClose) / entryClose) * 10_000 : 0;
        if (belowEntryBps > ENTRY_STOP_BPS || trend < -EXIT_BPS) {
          orders.push({
            side: 'sell',
            symbol,
            qty,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          });
        }
      }
    }
    return orders;
  },
});
