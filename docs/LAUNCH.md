# Launch record

Where everything is deployed, and the transactions that show each part working for the first time. All links open on Solscan.

## Programs

| | Network | Address |
|---|---|---|
| ScoreFeed (ours) | devnet | [`5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3`](https://solscan.io/account/5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3?cluster=devnet) |
| pm-AMM (PREDICT) | devnet and mainnet | [`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`](https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet) |
| Test USDC mint | devnet | [`3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`](https://solscan.io/account/3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ?cluster=devnet) |
| USDC | mainnet | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` |

## Wallets

| | Network | Address |
|---|---|---|
| Keeper (scores, shield, settlement) | devnet | [`3LpS3ZUAS1xuQxhLygtGgti6cB7uj4dQQrYnyjg3WuwB`](https://solscan.io/account/3LpS3ZUAS1xuQxhLygtGgti6cB7uj4dQQrYnyjg3WuwB?cluster=devnet) |
| Rewind | devnet | [`8uUhVJAy1SbMzXFUncY7iCM56oZW5S3f3LQyytysP3tE`](https://solscan.io/account/8uUhVJAy1SbMzXFUncY7iCM56oZW5S3f3LQyytysP3tE?cluster=devnet) |
| Keeper (player pools) | mainnet | [`76BmPkrYYyrPJrzX9adtn3p8dYbn1zf1TZUMVdXVnoiM`](https://solscan.io/account/76BmPkrYYyrPJrzX9adtn3p8dYbn1zf1TZUMVdXVnoiM) |

The house sniper's address is printed in every Arena round's `open` record and on the Rewind page.

## Firsts

| What | When (UTC) | Transaction |
|---|---|---|
| First shield move: score and price in one transaction | 3 Dec 2026, 00:59 | [`2xzZbBjn…oucv`](https://solscan.io/tx/2xzZbBjnFDTNRynhY2U6wUw4g2GSA2arsXARDXJ3dVqUWFSZEmiXNw491mEbmyzQ92ESFr3BeFGiXQed5KJMoucv?cluster=devnet) |
| First two-source final (ESPN and CBS agree, 119–103) | 3 Dec 2026, 02:19 | [`mGT9j3qS…KDKkB`](https://solscan.io/tx/mGT9j3qSsV5r2baPgzffw2FMwjN9yXYkVkuoucW2JNxd6ZLLCj81an9qyRVuekW6LX3eqko7CTJNfnLRy6UDKkB?cluster=devnet) |
| First payout to an outside liquidity provider ($9.87, their share of what the shield kept) | 4 Dec 2026, 08:03 | [`3thE8B1s…X7HQ`](https://solscan.io/tx/3thE8B1sdbG8XNaxLrqZqoRxxfx54o5LdS5TXAYmNN8JVocesnGza1W5wBEnZ5DQtvvUU8mdswmwAHY4KTcQX7HQ?cluster=devnet) |
| A Rewind round: hash published before trading | 5 Dec 2026 | [`582tVHgT…qLWb`](https://solscan.io/tx/582tVHgTwRHV5Xg57QL37stob5FtSFU89sYGvnwv77ns2RMYjDCH7r3D7B11K4VVC5qDPNDvhzs2mArWwD8DqLWb?cluster=devnet) |
| The same round: game revealed and checked | 5 Dec 2026 | [`528pT5Hp…5pq7Xq`](https://solscan.io/tx/528pT5Hp1d3DLG4tBFU9sYtx6XzqnrLjeSk17YA4oFNjhiRcsERP8dEm4WoK4obWqfCgGqJEkbxieARXUQ5pq7Xq?cluster=devnet) |

## Hosting

| Part | Where |
|---|---|
| Site | Vercel, deployed from `main`: https://vantline.vercel.app |
| Keeper | GitHub Actions, `.github/workflows/keeper.yml`, back-to-back runs with a watchdog |
| Keeper state | `refs/keeper/state`, encrypted |
| RPC | Helius on the server; the browser reads mainnet through `/api/rpc` |

## Deploying the program again

Devnet only accepts SBPFv3 programs, so it is built with the Agave 4.x toolchain under WSL:

```bash
wsl -d Ubuntu-24.04 --cd /path/to/repo -- bash scripts/build-program.sh
wsl -d Ubuntu-24.04 --cd /path/to/repo -- bash scripts/deploy-devnet.sh
```
