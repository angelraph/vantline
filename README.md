<p align="center">
  <img src="brand/vantline-logo.png" alt="Vantline" width="320" />
</p>

<h3 align="center">Live markets on every game, on Solana.</h3>

<p align="center">
  The price moves with every score. Cash out any second. Every score is written on-chain, and finals need two feeds to agree.
</p>

---

## What it is

Vantline runs an in-play market for every NBA and NFL game, and for soccer in the Premier League, La Liga, Serie A, the Bundesliga, Ligue 1 and the Champions League. Each market is a [pm-AMM](https://www.paradigm.xyz/2024/11/pm-amm) pool, opened automatically before tip-off and seeded at the pregame line. While the game is on, a keeper watches two independent score feeds (the fastest one drives live updates, finals need both) and, on every score, sends **one Solana transaction** that:

1. writes the score to the open **ScoreFeed** program,
2. moves the pool to the new fair price with fee-free YES↔NO swaps (the **score shield**), and
3. logs how much value that rebalance captured in a memo.

That last part is the point. In-play AMMs usually die because a score leaves the pool with a stale price for a few seconds, and fast traders take the difference out of the LPs' pockets. Here the new price lands with the score, and the amount recaptured is auditable from chain. If the keeper is short of shares the move is partial and the next update finishes it. Those gains land in the keeper wallet, which supplies the starting liquidity. On devnet, outside LPs (one-tap deposit on every game page) are credited with their pro-rata share of each capture at that moment and paid in USDC at settlement, with a `lpshare` memo (`keeper/src/lpshare.ts`).

## Repo layout

```
apps/web/            Next.js app: markets, live scores, game pages, bets, stats, docs, Blinks, embed widget
programs/scorefeed/  Anchor program: per-game score accounts, sequence checks, two-source finals, challenge window
keeper/              Node service: ESPN + CBS feeds, consensus, fair price, score + shield transactions, settlement
packages/model/      Fair-price model (win probability from score, clock and pregame line), tested against the pm-AMM math
packages/config/     Devnet / mainnet configuration and the ScoreFeed IDL
scripts/             Build and deploy helpers for the program (WSL)
brand/               Logo files
```

## Deployed

| | Devnet |
|---|---|
| ScoreFeed program | `5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3` |
| pm-AMM program | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Test USDC mint | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` |

The pm-AMM program has the same id on mainnet, where markets use real USDC (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`). The app has a Devnet / Mainnet switch in the header.

## Rewind: a live market at any hour

`/rewind` plays the last eight minutes of a real, close NBA finish as a live pm-AMM market on devnet, in about five minutes, with the teams hidden until the end. Anyone can start a round, and everyone on the page plays the same one.

1. The player's wallet sends a 20,000-lamport request with the memo `vantline-rewind:start`.
2. The keeper (`keeper/src/rewind.ts`) picks a finish, opens a 302-second market and posts the SHA-256 hash of the game data before trading starts.
3. At each basket, one transaction posts the score and moves the pool to fair value, the same shield code that live games use (`keeper/src/shield.ts`).
4. The final reveals the game data. The browser checks it against the hash, the market settles and winners claim.

The keeper knows the result in advance, so Rewind is test money only and the code refuses to run on a real-money cluster. It has its own wallet and writes nothing to ScoreFeed, so replays never mix with live scores or the live stats. Every record is signed inside the memo, since anyone can send a memo that mentions our accounts. Our own test wallets are left off the leaderboard.

`keeper/src/rewind-library.ts` builds the set of finishes and `keeper/src/rewind-setup.ts` makes and funds the wallet. The set itself is not in the repo, because it would give away the answers.

## The model

For a game with a fraction `f` of regulation left, a current home margin `m` and a pregame home spread `s`:

```
P(home wins) = Φ( (m − s·f) / (σ·√f) )
```

`σ` is the standard deviation of a full game's final margin: 12 points for the NBA, 13.5 for the NFL. Soccer uses a goal model instead (`packages/model/src/soccer.ts`): expected goals from the three-way odds and the over/under line, Poisson arrivals, and a price refresh every time the fair value drifts by 2 points. A soccer market asks "does the home team win in 90 minutes?", so a draw settles it to NO. Early on the pregame line dominates; late in the game a single possession can move the price a long way. Tests in `packages/model/test` check the model and the rebalance planner against the pm-AMM SDK's own math.

## Player pools

Any upcoming game can also have a player pool, opened and paid for by a user's own wallet (`packages/model/src/pools.ts`, `keeper/src/pools.ts`). It is a pm-AMM bet vault: stakes close a minute before the start, none of the pot goes into a tradable pool, and the winning side splits it. The keeper is the resolver. It launches the pool, waits for a two-source final plus the 30-minute correction window, and settles. It never holds stakes.

On mainnet the wallet that opens a pool also pays a 0.035 SOL launch deposit, because launching locks about 0.028 SOL of rent. If the pool doesn't launch, the deposit goes back less 0.001 SOL, and the program refunds every stake.

## Replay: shield on vs. off

`keeper/src/replay.ts` takes the score updates the keeper actually posted and runs each game through the pm-AMM twice. With the shield off, the pool keeps the old price after a score and a sniper makes the most profitable USDC trade against it, paying the 2% fee. With it on, the score transaction moves the pool to fair value first. Feed gaps of more than three minutes of game clock are skipped.

On the 11 NBA games of 2 Dec 2026 ($100 of liquidity each), snipers would have taken about $833 from LPs with the shield off; with it on, about $1,158 is kept. The live shield captured $512 on the same night, limited by keeper inventory. Results are on the stats page.

```bash
cd keeper && npx tsx src/replay.ts
```

## ScoreFeed

- `init_feed(quorum, final_quorum)`: one feed per keeper authority.
- `init_game`: one account per game, PDA `["game", feed, game_id]`.
- `post_update`: sequence must be exactly `last + 1`, the period can't go backwards, and the update needs the live quorum.
- `finalize`: needs the final quorum (two sources). A tied basketball score is rejected; elsewhere a draw counts as "home did not win". Opens a 30-minute challenge window.
- `correct_final`: official corrections, only inside the window.
- `set_market`: links the pm-AMM market that settles on this game.

Events: `GameCreated`, `ScoreUpdated`, `GameFinal`. The sources bitmap is 1 = ESPN, 2 = CBS Sports.

## Run it locally

Requirements: Node 20+, pnpm.

```bash
pnpm install
pnpm test                 # model + feed parser tests
pnpm web                  # http://localhost:3000
```

The keeper (devnet):

```bash
cd keeper
npx tsx src/main.ts --cluster devnet          # live
npx tsx src/main.ts --cluster devnet --dry    # read feeds, print what it would send
```

The keeper key is read from `keys/keeper-devnet.json` (created if missing). On devnet it tops itself up from the pm-AMM faucet. Mainnet is refused unless `MAINNET_KEEPER=1` is set.

### Environment

| Variable | Used by | Purpose |
|---|---|---|
| `NEXT_PUBLIC_DEVNET_RPC` / `DEVNET_RPC` | web, keeper | Devnet RPC. The public endpoint rate-limits; a free Helius or Triton key helps a lot. |
| `NEXT_PUBLIC_MAINNET_RPC` / `MAINNET_RPC` | web, keeper | Mainnet RPC |
| `NEXT_PUBLIC_MAINNET_KEEPER_PUBKEY` | web | Finds mainnet markets opened by the keeper |
| `SCOREFEED_AUTHORITY` | web | Feed authority whose game accounts are read (defaults to the devnet keeper) |
| `SPORTS` | keeper | `nba`, `nfl`, `soccer` (all six competitions) or a single league such as `epl`, comma-separated |
| `MAINNET_POOLS=1` / `NEXT_PUBLIC_MAINNET_POOLS=1` | keeper, web | Turns on player pools on mainnet |
| `MAINNET_KEEPER=1` | keeper | Allows the keeper to run on mainnet |

### Running the keeper without a laptop

`.github/workflows/keeper.yml` runs the devnet keeper on GitHub Actions in back-to-back runs of just under six hours. Each run first queues the next one, and the concurrency group holds it until the current run ends, so there is no gap and exactly one keeper runs at a time. `keeper-watchdog.yml` checks every ten minutes and starts a run only if none is running or queued. `keeper/run-ci.sh` restores the state from `refs/keeper/state` (a Git ref that is not a branch, so Vercel never tries to deploy it), where it is stored encrypted (it holds the Rewind answers), and saves it back every two minutes.

1. `cd keeper && npx tsx src/setup-server.ts --github` stores the keys, the RPC URL and the state key as repository secrets.
2. `npx tsx src/setup-server.ts --cutover`, while no game is live: stops the local keeper, uploads its state and switches the workflow on (repository variable `KEEPER_ON=1`).
3. `--back` switches it off and brings the state back to `data/`.

The `Dockerfile` runs the same keeper on any container host, with keys and state on a volume at `/data` and a health check on `/health`.

### Building the program

Devnet only accepts SBPFv3 deployments, so the program is built with the Agave 4.x toolchain:

```bash
wsl -d Ubuntu-24.04 --cd /path/to/repo -- bash scripts/build-program.sh
wsl -d Ubuntu-24.04 --cd /path/to/repo -- bash scripts/deploy-devnet.sh
```

## Embeds and Blinks

- Widget: `<iframe src="https://vantline.vercel.app/embed/<game-id>" width="380" height="250">`
- Blink: `GET /api/actions/game/<game-id>`, with `/actions.json` at the root.
- JSON: `/api/games`, `/api/game/<id>`, `/api/scores?date=YYYYMMDD`, `/api/stats`.

## Trust model

The keeper is run by Vantline today. The program stops it from posting out of order or changing a final after the challenge window, and rejects a final that isn't marked as agreed by two sources. The keeper does that comparison itself and its key settles the markets, so you are trusting it to do both honestly. Everything it does is public and can be checked against the real result. More sources, multiple keepers and a public dispute flow are next.

## License

MIT
