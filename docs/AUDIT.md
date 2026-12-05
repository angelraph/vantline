# Internal review

This is our own review of Vantline: what you are trusting, what each key can do, and what isn't solved yet. It is not a third-party audit. Nothing here has been audited externally.

Reviewed at commit `5fbabe2` (5 Dec 2026).

## Trust model in one paragraph

Vantline runs a keeper. The keeper reads two score feeds, writes scores to ScoreFeed, moves pools with the shield, and settles markets. The ScoreFeed program limits *how* it can do that (ordering, quorum, challenge window), but not *what* it reports. You are trusting the keeper to report the real score and to settle on the real result. In exchange, everything it does is a public transaction with a signed record, so a wrong score or a wrong settlement can be seen and proved by anyone.

## What the program enforces

`programs/scorefeed/src/lib.rs`:

| Check | Effect |
|---|---|
| `has_one = authority` on every write | Only the feed's authority can write to its games |
| `seq == last + 1` | No skipped, replayed or reordered updates |
| `period >= last period` | Time can't go backwards |
| `sources.count_ones() >= quorum` | Live updates need the live quorum, finals need the final quorum |
| No tied basketball finals | A tie can't settle an NBA market by mistake |
| 30-minute challenge window | `correct_final` only inside the window; `settled()` only after it |
| `fair_bps <= 10000` | No impossible prices |

What it does **not** enforce: the `sources` bitmap is set by the keeper. The program checks that two bits are set, not that two feeds really agreed. The keeper does that comparison off chain (`keeper/src/consensus.ts`).

## Keys and what they can do

| Key | Where it lives | Can do | Can't do |
|---|---|---|---|
| Devnet keeper `3LpS3ZUA…uwB` | GitHub Actions secret, local `keys/` (git-ignored) | Write scores, shield-swap from its own inventory, resolve the markets it created | Touch user funds; change a final after the window |
| Rewind wallet `8uUhVJAy…3tE` | Same | Run Rewind rounds and the house sniper on devnet | Run on mainnet: `RewindKeeper` refuses a real-money cluster |
| House sniper | Derived from the Rewind key, never stored | Trade the two Arena pools with test USDC | Anything the Rewind key can't |
| Mainnet keeper `76BmPkrY…oiM` | Same as above | Launch user-funded player pools and resolve them | Hold stakes: the pm-AMM bet vault holds them, and refunds them if the pool never launches |
| Devnet fee sponsor | Vercel env `DEVNET_SPONSOR_KEY` (optional) | Send a little devnet SOL to a new test wallet | Anything on mainnet |
| Helius RPC key | Vercel and GitHub secrets | Server-side RPC | It never reaches the browser |

No key is in the repository. `keys/` and `data/` are git-ignored, and the keeper state in CI (`refs/keeper/state`) is encrypted because it holds the Rewind answers.

## Web app

- **Test wallets.** The in-browser wallet keeps its secret key in `localStorage`. It is devnet only and the code says so. Mainnet needs a real wallet (Phantom, Solflare).
- **RPC relay** (`apps/web/src/app/api/rpc/route.ts`). The browser's mainnet reads go through our own server so the Helius key stays private. It accepts only an allowlist of read and send methods, caps request size and batch length, and forwards nothing else.
- **Records are signed inside the memo.** The fast way to read memos (`getSignaturesForAddress`) doesn't say who signed the transaction, and anyone can send a memo that mentions our accounts. Every Vantline record carries an ed25519 signature of its own text, and the site ignores records that don't verify.
- **Blinks** build unsigned transactions for the user's wallet to sign. The server never signs for the user.
- `/.well-known/security.txt` says how to report a problem.

## Known gaps

1. **Trusted reporting.** One keeper reports scores and settles. A wrong final inside the 30-minute window can be corrected; after it, it can't. The fix is several independent reporters with the program counting their signatures, plus a bonded dispute. Not built.
2. **Feed quorum is the keeper's word.** See above.
3. **Shield inventory.** The shield can only sell what the keeper holds. A big move with little inventory is partial, and the stale remainder is snipeable until the next update. The memo records this (`pa` ≠ `fair`).
4. **Model risk.** The fair price is a simple model. A bad price moved instantly is still a bad price. The shield fixes staleness, not model error.
5. **Keeper uptime.** Runs on GitHub Actions in back-to-back six-hour jobs with a watchdog. A gap means stale prices until it's back. Markets don't need the keeper to stay solvent, only to stay fresh and to settle.
6. **Rewind knows the answer.** Fine for test money, which is why it can't run on mainnet.

## Tests

- `packages/model`: 34 tests (model, replay, memo signing, Rewind scripts and hashes).
- `keeper`: 55 tests (engine, feeds, soccer, player pools, LP share, Rewind, Shield Arena).
- CI runs both on every push, plus a typecheck and a web build (`.github/workflows/test.yml`).
