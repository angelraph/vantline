# Rewind

Most people who look at a sports market do it when no game is on. Rewind fixes that: it plays the last eight minutes of a real, close NBA game as a live market on devnet, in about five minutes, with the teams hidden until the end.

## A round

1. A player's wallet sends 20,000 lamports to the Rewind wallet with the memo `vantline-rewind:start`. The site's test wallet does this in one tap.
2. The keeper (`keeper/src/rewind.ts`) picks a finish it hasn't used lately, opens a 302-second pm-AMM market at the score-adjusted price, stocks it with liquidity, and posts an `open` record with the SHA-256 hash of the game data.
3. A short lobby, then the clock runs. At each basket one transaction posts the score and moves the pool to fair value, with the same shield code that live games use.
4. When the clock ends, a `final` record reveals the game, the date and the salt. The browser hashes them and checks the result against the hash published before trading. The market settles and winners claim.
5. The keeper works out every player's result from their token balances on chain and posts the leaderboard as a `board` record.

Everyone on the page plays the same round. A new request during a round is ignored.

## Why players can trust it

- The game is fixed before trading, by the hash in the `open` record. The browser checks the reveal itself.
- Every score update is a transaction signed by the Rewind wallet, and the page shows each one.
- Records are signed inside the memo text, so a memo from someone else that mentions our accounts is ignored.

## Why it stays on test money

The keeper knows how each game ends. That's fine for practice and never fine for real money, so `RewindKeeper` refuses to start on a real-money cluster. It has its own wallet and writes nothing to ScoreFeed, so replays never mix with live scores or the live stats.

## Records

All are memos of the form `vantline:{"v":3,"rw":<round id>,"t":<type>,...,"s":<signature>}`.

| Type | Fields |
|---|---|
| `open` | `m` market, `k` hash, `p0` clock start, `e` end, `h`/`a` starting score, `f` fair price; with the Arena, `tw` and `sn` |
| `score` | `n` update number, `c` clock, `h`/`a`, `f` fair price, plus the shield fields when it moved the pool |
| `snipe` | see `docs/ARENA.md` |
| `final` | `h`/`a`, `g` ESPN id, `d` date, `hm`/`aw` teams, `x` salt, `ev` packed events, `cap` total captured; with the Arena, `tw`, `to`, `ts`, `lk` |
| `board` | `pl` players, `top` as `[wallet, pnl in cents, rounds]` |

## The finishes

`keeper/src/rewind-library.ts` builds the set from ESPN play-by-play: close games, last eight minutes, scoring events only. The set is not in the repo, because it would give away the answers. In CI it is stored encrypted with the keeper state.

## Limits

- One round at a time, with a daily cap, so a busy page queues rather than opening many markets.
- Each round's rent (about 0.028 SOL, twice with the Arena) is recovered after settlement, but the wallet needs a float.
