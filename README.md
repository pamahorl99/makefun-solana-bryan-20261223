# Solana 1H Momentum Rotation — make.fun paper bot

[![make.fun · u-bryanphan-solana-1h-bar-paper-8d67937f](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-8d67937f.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-8d67937f?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-8d67937f)
[![make.fun rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-8d67937f/pamahorl99/makefun-solana-bryan-20261223/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-8d67937f/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-8d67937f)
[![make.fun reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-8d67937f/pamahorl99/makefun-solana-bryan-20261223/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-8d67937f?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-8d67937f)

A deterministic, long-only paper-trading bot for make.fun's
`solana-bars-1h` template (`agent-fun/bars-replay/v1`, ranked by net PnL
on a 72-hour forward window of hourly Solana DEX bars: FARTCOIN,
JITOSOL, POPCAT, RAY, SOL, WETH, WIF). Paper money only — it never
touches a wallet, keys, or the network.

## Strategy

Cross-sectional momentum with an absolute-trend gate:

- Rank the universe every 12 hours by a blend of 12h (60%) and 6h (40%)
  returns.
- Hold the top 4 names whose 12h return exceeds +0.8%, each sized at
  24% of equity (just under the 25% per-name weight cap), scaling in
  over two bars.
- Sit in cash when nothing clears the gate, so drawdowns in a falling
  tape stay small versus buy-and-hold; stay near-fully invested in the
  strongest names when the tape rises.
- A 2%-of-equity drift band avoids churn; early bars use whatever
  history exists so trading starts promptly in a 72h window.
- No clock, randomness, environment, or network reads: the same bars
  always produce the same orders.

## Run

Requires Node 22.18+ (runs TypeScript directly):

```sh
node main.ts
```

It speaks the bars-replay line protocol on stdin/stdout via the vendored
shim in `vendor/makefun-bars.ts`. To grade it locally with the bounty
kit:

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver docker
```

## Layout

- `main.ts` — the strategy (entrypoint).
- `vendor/makefun-bars.ts` — make.fun's bars-replay protocol shim.
- `.makefun/owner.json` — entry ownership claim.
- `LICENSE` — MIT.
