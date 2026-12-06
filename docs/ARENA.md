# The Shield Arena

The shield's numbers used to be either simulated (the replay) or self-reported (the `cap` field the keeper writes). The Arena turns them into a live A/B test that anyone can check, and anyone can join.

## What it is

Every Rewind round now opens two pm-AMM markets on the same hidden game:

- **Shielded**: the normal round. Every score moves the pool to fair value in the same transaction.
- **Open**: a twin with the same opening price, the same liquidity and the same end time. Nothing moves it except traders.

A **house sniper** then does what a fast trader would. A few seconds after each score (6 by default, `SNIPER_DELAY`), it looks at both pools and buys the side that is now underpriced, if the trade is worth more than its cost after the 2% fee. Each trade carries a memo with the value it took at the fair price.

What the sniper takes from the open pool is the leak. What it takes from the shielded pool is what the shield missed. The difference is the shield's real effect, measured with real trades.

## You get the first shot

On the Rewind page the Arena panel shows the fair price, the shielded price and the open price side by side. When a score leaves the open pool behind, a **Snipe window** opens with a countdown to the house sniper and a one-tap **Snipe it** button ($10 of test USDC, from the in-browser test wallet). You can cash out, or hold and claim at settlement like any market.

The house sniper waits so a person always has a few seconds to beat it.

## How it's built

| Part | File |
|---|---|
| Sniper wallet, trade sizing, funding, claims | `keeper/src/sniper.ts` |
| Twin market, sniper timing, settlement, records | `keeper/src/rewind.ts` |
| Tests | `keeper/test/arena.test.ts` |
| Round data and totals for the site | `apps/web/src/lib/server/rewind.ts`, `apps/web/src/app/api/arena/route.ts` |
| Panel and Snipe button | `apps/web/src/components/ArenaPanel.tsx` |
| Live A/B totals | `/stats` |

**The sniper's wallet** is derived from the Rewind wallet (`sha256(secret ‖ "vantline-house-sniper")`), so there is no extra secret to manage. The Rewind wallet pays its fees and tops it up with test USDC before each round. Its address is in every round's `open` record and on the page.

**Sizing.** `planSnipe` tries 48 amounts up to $25, quotes each with the exact pm-AMM swap maths, and keeps the one with the highest value at fair price minus the USDC paid. Below $0.05 of edge it does nothing.

**Records.** All signed by the Rewind wallet:

| Record | Fields |
|---|---|
| `open` | adds `tw` (twin market) and `sn` (sniper address) |
| `snipe` | `n` (score update it followed), `pool` (`open` or `shield`), `f` (fair price), `e` (edge, raw USDC), `in` (amount in), `d` (direction) |
| `final` | adds `tw`, `to` (taken from the open pool), `ts` (taken from the shielded pool), `lk` (times the sniper looked) |

**Fairness to players.** The sniper's trades carry a Rewind memo, so they are left out of player results, and its address is excluded from the leaderboard.

**Cost.** A twin locks about 0.028 devnet SOL of rent until it is recovered after settlement. The keeper skips the twin when the Rewind wallet is low on SOL, and the round runs as before.

## Reading the numbers

Each round's `final` record has the totals, and `/api/arena` adds them up across recent rounds. Every round in `last` links to its final record, and every snipe on the Rewind page links to its trade.

## First result

Round 12 (6 Dec 2026), one hidden NBA finish, two $100 pools, 19 looks by the sniper at each:

| | Open pool | Shielded pool |
|---|---|---|
| Taken by the house sniper | **$11.38** in 3 trades | **$0.00** |

A person also used the Snipe button during the round, which is why the sniper's third trade found only $0.30 left.

Checking one trade by hand, [`2YWw3hUs…yANSi`](https://solscan.io/tx/2YWw3hUszox1cDa2NtjeNGP5HacqciTazdpNLsZkycm5vTmCkC82UbUgnh7u6YNWvkeaYmuZpdJnMu63vqcyANSi?cluster=devnet): the sniper paid 25 test USDC and received 51.068 NO shares. At the fair price of 40.91% for YES, a NO share is worth 0.5909, so the shares are worth $30.18: an edge of $5.18, which is the `e` in its memo. Final record: [`5WssHUxv…UkY8AV`](https://solscan.io/tx/5WssHUxvTyxe3nNyHV6R73nsVDTvogx6XY4vRkxAGxxwJfL4RTSNSvnxmqiBnVftpMLhUkRWkJzK8nt5k1UkY8AV?cluster=devnet).

The first Arena round (11) shows $0 for both pools: the sniper's transactions ran out of compute budget and none landed. That was fixed before round 12.

## Limits

- One sniper with fixed rules is a lower bound on what real snipers would take, not an upper bound.
- The sniper and the shield share a keeper, so the sniper knows the fair price the moment the shield does. That is the point (it is the fastest possible trader), but it means the open pool's losses are what a perfect sniper takes.
- Rewind runs on devnet with test USDC. The live-game shield is the same code.
