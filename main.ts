// Solana 1H momentum-rotation paper bot (agent-fun/bars-replay/v1).
//
// Idea: long-only cross-sectional momentum with an absolute-trend gate.
// Every rebalance, rank the universe by a blend of 12h and 6h returns,
// hold the top 4 names whose 12h return clears +0.8%, each at 24% of
// equity (just under the 25% weight cap), and sit in cash otherwise.
// In a falling tape the gate keeps the bot mostly in cash, which is how
// it beats buy-and-hold; in a rising tape it stays near-fully invested
// in the strongest names. Early bars (before 12h of history exists) use
// whatever history is available so a 72h final window still trades
// promptly and clears the minimum-trade guardrail.
// Deterministic: no clock, no randomness, no network, no environment.

import { runBars } from './vendor/makefun-bars.ts';
import type { OrderInput } from './vendor/makefun-bars.ts';

const LOOKBACK = 12; // hours for the main momentum leg
const FAST = 6; // hours for the fast leg
const TOP_N = 4; // names held at once
const REBALANCE_EVERY = 12; // hours between full rebalances
const ENTRY_GATE = 0.008; // 12h return must exceed +0.8% to hold
const TARGET_WEIGHT = 0.24; // per-name weight, under the 25% cap
const BAND = 0.02; // ignore drifts smaller than 2% of equity
const MAX_SLIPPAGE_BPS = 300;
const MIN_NOTIONAL = 1_000_000n; // 1 USDC in quote units

const closes = new Map<string, number[]>();
let barsSeen = 0;
// Target weights from the last full rebalance. Sell proceeds only land
// on the next bar, so rotation buys often cannot fund on rebalance day;
// remembering the target lets the next bar complete the rotation instead
// of waiting a whole rebalance cycle with idle cash.
let rememberedTarget = new Map<string, number>();
let barsSinceRebalance = 999;

function ret(series: number[], hours: number): number | null {
  const lb = Math.min(hours, series.length - 1);
  if (lb < 2) return null;
  const then = series[series.length - 1 - lb]!;
  const now = series[series.length - 1]!;
  if (then <= 0) return null;
  return now / then - 1;
}

await runBars({
  onBatch(state, batch) {
    for (const bar of batch.bars) {
      const series = closes.get(bar.symbol) ?? [];
      series.push(Number(BigInt(bar.c)));
      closes.set(bar.symbol, series);
    }
    barsSeen += 1;
    if (state.warmingUp) return [];

    const barIndex = barsSeen - 1;
    const early = barsSeen <= LOOKBACK + 1;
    const rebalanceDay = early || barIndex % REBALANCE_EVERY === 0;
    barsSinceRebalance += 1;
    if (!rebalanceDay) {
      // Follow-through only in the two bars after a rebalance, while
      // sell proceeds land. Later, an underweight name usually means
      // its price fell — topping that up would average into losers.
      if (barsSinceRebalance > 2) return [];
      const equityNow = Number(state.equity);
      if (equityNow <= 0 || rememberedTarget.size === 0) return [];
      const fills: OrderInput[] = [];
      let cashLeft = Number(state.cash) * 0.995;
      for (const [symbol, weight] of rememberedTarget) {
        const held = state.positions.get(symbol);
        const value = held ? Number(state.value(symbol, held.qty)) : 0;
        let spend = weight * equityNow - value;
        if (spend <= BAND * equityNow) continue;
        spend = Math.min(spend, cashLeft, Number(state.weightRoom(symbol)));
        const notional = BigInt(Math.floor(spend));
        if (notional < MIN_NOTIONAL) continue;
        fills.push({
          side: 'buy',
          symbol,
          notional_quote_units: notional,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
        });
        cashLeft -= spend;
      }
      return fills.slice(0, state.hello.caps.max_orders_per_bar);
    }

    // Rank by blended momentum; remember the slow leg for the gate.
    const ranked: { symbol: string; score: number; slow: number }[] = [];
    for (const symbol of state.symbols.keys()) {
      const series = closes.get(symbol);
      if (!series || series.length < 3) continue;
      const slow = ret(series, LOOKBACK);
      const fast = ret(series, FAST);
      if (slow === null || fast === null) continue;
      ranked.push({ symbol, score: 0.6 * slow + 0.4 * fast, slow });
    }
    ranked.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : 1));

    const equity = Number(state.equity);
    if (equity <= 0) return [];
    const target = new Map<string, number>();
    for (const pick of ranked.slice(0, TOP_N)) {
      if (pick.slow > ENTRY_GATE) target.set(pick.symbol, TARGET_WEIGHT * equity);
    }
    rememberedTarget = new Map(
      [...target.keys()].map((symbol) => [symbol, TARGET_WEIGHT] as const),
    );
    barsSinceRebalance = 0;

    const orders: OrderInput[] = [];
    // Sells first: trim or exit anything above its target weight.
    for (const [symbol, position] of state.positions) {
      const value = Number(state.value(symbol, position.qty));
      const wanted = target.get(symbol) ?? 0;
      if (value - wanted > BAND * equity && value > 0) {
        const fraction = Math.min(1, (value - wanted) / value);
        const qty = (position.qty * BigInt(Math.floor(fraction * 1_000_000))) / 1_000_000n;
        if (qty > 0n) {
          orders.push({ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
      }
    }
    // Buys: only with cash already on hand (sell proceeds land next bar).
    // Scale in: half the gap now, the rest via follow-through over the
    // next two bars. This halves the cost of a single bad hourly print
    // and keeps trade count comfortably above the minimum guardrail
    // even in a quiet 72h window where few names clear the gate.
    let cashLeft = Number(state.cash) * 0.995;
    for (const [symbol, wanted] of target) {
      const held = state.positions.get(symbol);
      const value = held ? Number(state.value(symbol, held.qty)) : 0;
      let spend = (wanted - value) / 2;
      if (wanted - value <= BAND * equity) continue;
      spend = Math.min(spend, cashLeft, Number(state.weightRoom(symbol)));
      const notional = BigInt(Math.floor(spend));
      if (notional < MIN_NOTIONAL) continue;
      orders.push({
        side: 'buy',
        symbol,
        notional_quote_units: notional,
        max_slippage_bps: MAX_SLIPPAGE_BPS,
      });
      cashLeft -= spend;
    }
    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
