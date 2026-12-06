<p align="center">
  <img src="brand/vantline-logo.png" alt="Vantline" width="320" />
</p>

<h3 align="center">Live markets on every game, on Solana. The score and the new price land in the same transaction.</h3>

<p align="center">
  <a href="https://vantline.vercel.app"><b>Live site</b></a> ·
  <a href="https://vantline.vercel.app/rewind"><b>Play Rewind</b></a> ·
  <a href="https://youtu.be/31t8_wtigyY"><b>2-minute demo</b></a> ·
  <a href="docs/SHIELD.md">The shield</a> ·
  <a href="docs/ARENA.md">Shield Arena</a> ·
  <a href="docs/AUDIT.md">Internal review</a> ·
  <a href="SUBMISSION.md">Submission</a>
</p>

<p align="center">
  <a href="https://youtu.be/31t8_wtigyY"><img src="https://img.youtube.com/vi/31t8_wtigyY/maxresdefault.jpg" alt="Vantline demo video" width="640" /></a>
</p>

---

In-play markets on an AMM leak money. When a team scores, the pool still shows the old price for a few seconds, and whoever sees the score first takes the difference out of the liquidity providers. Vantline closes that gap. On every score, one Solana transaction writes the score on chain, moves the pool to the new fair price, and records how much value that move kept in the pool. There is no stale price left to snipe.

Built for the Solana Perps and Prediction Markets hackathon, on the PREDICT [pm-AMM](https://www.paradigm.xyz/2024/11/pm-amm).

## At a glance

| | |
|---|---|
| **Markets** | Every NBA and NFL game, plus the Premier League, La Liga, Serie A, Bundesliga, Ligue 1 and Champions League |
| **Network** | Solana devnet (all markets) and mainnet (user-funded player pools) |
| **Programs** | ScoreFeed (ours, Anchor) · pm-AMM (PREDICT, used as-is through SDK 0.2.0) |
| **Live on devnet** (5 Dec) | 47 games on chain · 1,202 verified score updates · 825 shield moves · about $984 of test USDC kept in pools · 21 two-source finals |
| **Replay, 11 NBA games** | Shield off: about $833 taken by a sniper. Shield on: about $1,158 kept |
| **Shield Arena** | A shielded pool and an unshielded twin on the same game, with a real sniper hitting both. First round: open pool lost $11.38, shielded pool $0.00. [How it works](docs/ARENA.md) |
| **Tests** | 34 model + 55 keeper, run in CI with typechecks and a web build |
| **Try it** | No wallet needed: the site makes a test wallet in your browser and funds it |

Live numbers come from [`/stats`](https://vantline.vercel.app/stats), which reads them from chain.

## Contents

- [Live on chain](#live-on-chain)
- [Product tour](#product-tour)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Verification and security](#verification-and-security)
- [Build log](#build-log)
- [Quickstart](#quickstart)
- [Repository layout](#repository-layout)
- [Risks and limits](#risks-and-limits)

## Live on chain

| | Address |
|---|---|
| ScoreFeed program (devnet) | [`5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3`](https://solscan.io/account/5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3?cluster=devnet) |
| pm-AMM program (devnet and mainnet) | [`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`](https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet) |
| Keeper (devnet) | [`3LpS3ZUAS1xuQxhLygtGgti6cB7uj4dQQrYnyjg3WuwB`](https://solscan.io/account/3LpS3ZUAS1xuQxhLygtGgti6cB7uj4dQQrYnyjg3WuwB?cluster=devnet) |
| Rewind wallet (devnet) | [`8uUhVJAy1SbMzXFUncY7iCM56oZW5S3f3LQyytysP3tE`](https://solscan.io/account/8uUhVJAy1SbMzXFUncY7iCM56oZW5S3f3LQyytysP3tE?cluster=devnet) |
| Player pools keeper (mainnet) | [`76BmPkrYYyrPJrzX9adtn3p8dYbn1zf1TZUMVdXVnoiM`](https://solscan.io/account/76BmPkrYYyrPJrzX9adtn3p8dYbn1zf1TZUMVdXVnoiM) |
| Test USDC (devnet) | [`3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`](https://solscan.io/account/3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ?cluster=devnet) |

| Moment | Transaction |
|---|---|
| First shield move: score and price in one transaction (3 Dec) | [`2xzZbBjn…oucv`](https://solscan.io/tx/2xzZbBjnFDTNRynhY2U6wUw4g2GSA2arsXARDXJ3dVqUWFSZEmiXNw491mEbmyzQ92ESFr3BeFGiXQed5KJMoucv?cluster=devnet) |
| First final agreed by two feeds (3 Dec) | [`mGT9j3qS…KDKkB`](https://solscan.io/tx/mGT9j3qSsV5r2baPgzffw2FMwjN9yXYkVkuoucW2JNxd6ZLLCj81an9qyRVuekW6LX3eqko7CTJNfnLRy6UDKkB?cluster=devnet) |
| First payout to an outside LP, $9.87 of what the shield kept (4 Dec) | [`3thE8B1s…X7HQ`](https://solscan.io/tx/3thE8B1sdbG8XNaxLrqZqoRxxfx54o5LdS5TXAYmNN8JVocesnGza1W5wBEnZ5DQtvvUU8mdswmwAHY4KTcQX7HQ?cluster=devnet) |
| Rewind: game hash published before trading (5 Dec) | [`582tVHgT…qLWb`](https://solscan.io/tx/582tVHgTwRHV5Xg57QL37stob5FtSFU89sYGvnwv77ns2RMYjDCH7r3D7B11K4VVC5qDPNDvhzs2mArWwD8DqLWb?cluster=devnet) |
| Rewind: game revealed, checked in the browser (5 Dec) | [`528pT5Hp…5pq7Xq`](https://solscan.io/tx/528pT5Hp1d3DLG4tBFU9sYtx6XzqnrLjeSk17YA4oFNjhiRcsERP8dEm4WoK4obWqfCgGqJEkbxieARXUQ5pq7Xq?cluster=devnet) |

Full record: [docs/LAUNCH.md](docs/LAUNCH.md).

## Product tour

| | |
|---|---|
| <img src="media/home.png" alt="Home page" /> | <img src="media/game.png" alt="A live game" /> |
| **Home.** Every game with a market, live ones first. | **A live game.** The price follows the score. Green dots are shield moves, each one a transaction. |
| <img src="media/rewind.png" alt="Rewind" /> | <img src="media/stats.png" alt="Stats" /> |
| **Rewind and the Shield Arena.** A real NBA finish as a five-minute market, with a shielded pool and an open twin side by side. | **Stats.** Read from chain: games, updates, shield moves, value kept, live A/B. |

<p align="center"><img src="media/phone-game.png" alt="A live game on a phone" width="300" /></p>

## How it works

**1. A market for every game.** Before tip-off the keeper opens a pm-AMM market at the pregame line and links it to the game's ScoreFeed account. You buy home or away, cash out any time, and claim if you win.

**2. The score shield.** The keeper reads ESPN and CBS Sports. On each score it sends one transaction that:

1. writes the score to ScoreFeed (`post_update`, sequence must be exactly last + 1),
2. moves the pool to the new fair price with a fee-free YES↔NO swap from keeper inventory,
3. adds a signed memo with the swap and the value it kept (`cap`).

Details and memo format: [docs/SHIELD.md](docs/SHIELD.md).

**3. The fair price.** For basketball and football, with a fraction `f` of regulation left, home margin `m` and pregame spread `s`:

```
P(home wins) = Φ( (m − s·f) / (σ·√f) )
```

`σ` is 12 points for the NBA and 13.5 for the NFL. Soccer uses Poisson goals from the three-way odds and the over/under line, and a market asks "does the home team win in 90 minutes?", so a draw settles it to NO.

**4. Finals.** A final needs both feeds to agree. It opens a 30-minute window for corrections, then the market settles.

**5. Liquidity providers get paid.** Anyone can deposit into a game's pool from its page. On devnet, each capture is credited to outside LPs pro rata at that moment and paid in USDC at settlement, with an `lpshare` memo (`keeper/src/lpshare.ts`).

**6. Rewind.** The last eight minutes of a real close NBA game, teams hidden, as a live market in five minutes. The game's hash is published before trading, and the browser checks the reveal. [docs/REWIND.md](docs/REWIND.md)

**7. The Shield Arena.** Each Rewind round also opens an unshielded twin. A house sniper trades both pools after every score, and you can beat it to the open one with a Snipe button. What it takes from each pool is the shield's effect, measured with real trades. [docs/ARENA.md](docs/ARENA.md)

**8. Player pools.** Anyone can open a pot on an upcoming game, on devnet or mainnet. Everyone stakes their own USDC in a pm-AMM bet vault, the winners split it, and the program refunds every stake if the pool never launches. On mainnet the opener pays a 0.035 SOL launch deposit, because launching locks about 0.028 SOL of rent.

**9. Blinks and embeds.** `GET /api/actions/game/<id>` is a Blink; `/embed/<id>` is an iframe widget.

## Architecture

```mermaid
flowchart LR
  ESPN[ESPN feed] --> K
  CBS[CBS Sports feed] --> K
  K[Keeper<br/>GitHub Actions] -->|"one tx: post_update + shield swap + memo"| SF[(ScoreFeed<br/>program)]
  K --> PM[(pm-AMM<br/>markets)]
  K -->|"Rewind rounds, Arena twin, house sniper"| PM
  U[Browser<br/>test wallet or Phantom] -->|swap, cash out, claim| PM
  W[Next.js on Vercel] -->|read| SF
  W -->|read| PM
  U --> W
  W -->|"/api/rpc relay"| H[Helius RPC]
```

| Part | What it does |
|---|---|
| `programs/scorefeed` | Per-game score accounts, sequence and period checks, quorum, two-source finals, a 30-minute challenge window |
| `keeper` | Feeds and consensus, fair price, shield transactions, market lifecycle, settlement, LP share, player pools, Rewind and the Arena |
| `packages/model` | Win probability, rebalance planner, replay, memo signing, Rewind scripts. Tested against the pm-AMM SDK's own maths |
| `apps/web` | Markets, game pages, Rewind, stats, bets, docs, Blinks, embed, RPC relay |

The keeper runs on GitHub Actions in back-to-back runs of just under six hours. Each run queues its successor, the concurrency group holds it until the current run ends, and a watchdog restarts the chain if a run is ever dropped. State is stored encrypted in `refs/keeper/state`, a Git ref outside the branches.

## Verification and security

- **Everything is a transaction.** Every score, shield move, final, payout and Rewind step links to Solscan from the page where it shows.
- **Records are signed inside the memo.** Anyone can send a memo that mentions our accounts, so each Vantline record carries an ed25519 signature of its own text, and the site ignores records that don't verify.
- **Rewind can't be rigged after the fact.** The SHA-256 of the game is on chain before trading, and your browser checks the reveal.
- **The Arena measures the shield with real trades,** not a simulation and not the keeper's own estimate.
- **Keys stay out of the repo.** The Helius key never reaches the browser; the mainnet relay accepts only an allowlist of methods.
- **Internal review:** [docs/AUDIT.md](docs/AUDIT.md) covers the trust model, what each key can do, and the known gaps. Report a problem through [GitHub security advisories](https://github.com/angelraph/vantline/security/advisories/new) ([security.txt](apps/web/public/.well-known/security.txt)).

## Build log

| Day | What shipped |
|---|---|
| Up to 2 Dec | ScoreFeed program, fair-price model, pm-AMM integration, keeper with ESPN and CBS feeds |
| 2 Dec (US night) | First live NBA night on devnet, shield on every score, first two-source final. Replay of those 11 games: about $833 lost without the shield, about $1,158 kept with it |
| 3 Dec | Repo public, site live; soccer in six competitions; Rewind |
| 4 Dec | Player pools on mainnet; first payout to an outside LP; Helius RPC; keeper moved to GitHub Actions |
| 5 Dec | Submitted; mainnet RPC relay; the Shield Arena |

## Quickstart

Requirements: Node 20+ and pnpm.

```bash
pnpm install
pnpm test                 # model and keeper tests
pnpm web                  # http://localhost:3000
```

The keeper, on devnet:

```bash
cd keeper
npx tsx src/main.ts --cluster devnet          # live
npx tsx src/main.ts --cluster devnet --dry    # read feeds and print what it would send
```

The keeper key is read from `keys/keeper-devnet.json` (created if missing, git-ignored). On devnet it tops itself up from the pm-AMM faucet. Mainnet is refused unless `MAINNET_KEEPER=1` is set. Every setting is listed in [`.env.example`](.env.example).

Replay the shield on recorded games:

```bash
cd keeper && npx tsx src/replay.ts
```

Build and deploy the program (devnet only accepts SBPFv3, so it uses the Agave 4.x toolchain under WSL):

```bash
wsl -d Ubuntu-24.04 --cd /path/to/repo -- bash scripts/build-program.sh
wsl -d Ubuntu-24.04 --cd /path/to/repo -- bash scripts/deploy-devnet.sh
```

Running the keeper without a laptop: `npx tsx src/setup-server.ts --github` stores the keys and state key as repository secrets, `--cutover` switches the workflow on while no game is live, and `--back` brings it home. The `Dockerfile` runs the same keeper on any container host.

## Repository layout

```
apps/web/            Next.js app: markets, game pages, Rewind and the Arena, stats, bets, Blinks, embed, RPC relay
programs/scorefeed/  Anchor program: score accounts, ordering, quorum, two-source finals, challenge window
keeper/              Feeds, consensus, shield, settlement, LP share, player pools, Rewind, house sniper
packages/model/      Fair-price model, rebalance planner, replay, memo signing, Rewind scripts
packages/config/     Devnet and mainnet configuration, ScoreFeed IDL
docs/                The shield, the Arena, Rewind, internal review, launch record
media/               Screenshots
scripts/             Program build and deploy (WSL)
.github/workflows/   Tests on every push; the keeper and its watchdog
```

## Risks and limits

- **A trusted keeper.** The program enforces ordering, quorum and the challenge window, but the keeper reports the scores and settles. Everything it does is public and checkable; it is still trusted. Several independent reporters and a bonded dispute are the next step.
- **Inventory limits the shield.** A large move with little keeper inventory is partial until the next update.
- **Model risk.** The shield removes staleness, not model error.
- **Rewind stays on test money,** because the keeper knows how each replayed game ends.
- **Mainnet is player pools only.** No house money is in mainnet liquidity.

More in [docs/AUDIT.md](docs/AUDIT.md).

## License

[MIT](LICENSE)
