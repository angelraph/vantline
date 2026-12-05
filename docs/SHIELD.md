# The score shield

This is the core idea behind Vantline, and the reason in-play markets can run on an AMM at all.

## The leak

A pm-AMM pool only changes price when someone trades against it. When a team scores, the fair price jumps at once, but the pool keeps quoting the old price until a trade moves it. Whoever sees the score first buys the side that just got cheaper. The gap between the old price and the new fair price comes out of the liquidity providers.

The pm-AMM is already good at the slow part. Its liquidity shrinks as the clock runs down (`L_eff = L₀·√(T−t)`), so the steady loss from a drifting price stays even across the game. It has no answer to a jump, and a live game is mostly jumps.

## The fix

The keeper sends one transaction per score update with three instructions:

1. `post_update` on ScoreFeed: the new score, period, clock and sources, with a sequence number that must be exactly one more than the last.
2. A fee-free swap from keeper inventory (YES→NO or NO→YES) that moves the pool to the new fair price.
3. An SPL memo saying what the swap was and how much value it kept in the pool.

The score and the new price land in the same block, in the same transaction. There is no moment where the pool shows a stale price, so there is nothing to snipe.

The code is in `keeper/src/shield.ts` (the swap), `keeper/src/engine.ts` (when to send it) and `packages/model/src/replay.ts` (the maths that values it).

## Sizing the swap

The fair price comes from the model in `packages/model`: for basketball and football, `P(home) = Φ((m − s·f) / (σ·√f))` with margin `m`, pregame spread `s`, fraction of regulation left `f` and full-game spread `σ`. Soccer uses Poisson goals from the three-way odds.

Given the pool's reserves and the target price, `rebalancePlan` works out the exact swap that lands the pool on that price on the pm-AMM curve. If the keeper doesn't hold enough of the side it has to sell, the move is partial and the next update finishes it. The memo says so, by recording `pa` (price after) next to `fair`.

## The record

Every shield move carries a memo like this (fields shortened):

```
vantline:{"v":2,"g":"401909451","seq":96,"p":3,"c":50600,"h":82,"a":93,"f":162,"src":1,
          "shield":1,"dir":"yesToNo","in":9455332,"pb":247,"pa":162,"fair":162,"cap":...,"s":"<sig>"}
```

| Field | Meaning |
|---|---|
| `g`, `seq` | ESPN game id and the ScoreFeed sequence number |
| `p`, `c`, `h`, `a` | period, clock in ms, home and away score |
| `src` | sources bitmap: 1 = ESPN, 2 = CBS Sports, 3 = both |
| `dir`, `in` | swap direction and amount in (raw units) |
| `pb`, `pa`, `fair` | pool price before and after, and the fair price (basis points) |
| `cap` | value the move kept in the pool, raw USDC units |
| `s` | ed25519 signature of the record by the keeper, because anyone can send a memo that mentions our accounts |

`cap` is the value a sniper would have taken at that moment: the profit of the best trade from `pb` to `fair` on the same curve, after the 2% fee. Anyone can recompute it from the market account and the memo.

## How we know it works

Three ways, from weakest to strongest:

1. **Replay** (`keeper/src/replay.ts`). The real score updates from the 11 NBA games of 2 Dec 2026, run twice through the pm-AMM curve with $100 of liquidity each. With the shield off, a sniper takes about $833. With it on, about $1,158 stays in the pools. It's a simulation, and it says so.
2. **Live captures.** Every shield move on devnet logs `cap`. The stats page adds them up, and every row links to its transaction.
3. **The Shield Arena** (`docs/ARENA.md`). Two real pools on the same game, one shielded and one open, and a real sniper trading both. Its takings from each pool are the measured difference, on chain.
