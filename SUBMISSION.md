# Hackathon submission

The entry as it stands on the Solana Perps and Prediction Markets hackathon site (PREDICT pm-AMM and Helius tracks), last updated 7 Dec 2026.

## Project name

Vantline

## Short description

Live in-game sports markets on Solana. When a team scores, the score and the new pool price land in the same transaction, so fast traders can't drain the pool. I proved it live with a shielded pool, an unprotected twin and a real sniper. No game on? Play a 5 minute Rewind.

## Full description

The problem

I like betting during games, and I wanted to do it onchain. The trouble is that live markets on an AMM leak money. Every time someone scores, the pool keeps showing the old price for a few seconds. Whoever sees the score first buys the cheap side, and that money comes straight out of the liquidity providers' pockets. Nobody wants to provide liquidity into that, which is a big reason live betting still lives on centralised books.

I wanted to know how bad it really is, so I replayed 11 real NBA games from Dec 2 against a $100 pool each. With nothing protecting the pool, a sniper could have walked off with about $833.

What Vantline does

Every NBA, NFL and top league soccer game gets its own market on the PREDICT pm-AMM. It opens on its own before tip-off at the pregame line. You buy home or away, cash out whenever you like, and claim if you win.

The part I'm proudest of is the score shield. A keeper reads ESPN and CBS Sports, and when a score comes in it sends one Solana transaction that does three things. It writes the new score to ScoreFeed, a small Anchor program I wrote, so anyone can check it. It moves the pool to the new fair price with fee-free YES/NO swaps. And it adds a memo saying how much value that move kept in the pool.

Because the score and the price move together, there's no stale price left to snipe. So far the shield has made 2,425 moves across 88 games and kept about $2,452 of test USDC with the liquidity providers. Every move links to its transaction.

Finals need both feeds to agree, and then there's a 30 minute window for corrections before the market settles.

Proof you can watch: the Shield Arena

A replay is still a simulation, and I didn't want you to just take my word for it. So every Rewind round now runs two pools on the same game, with the same opening price and liquidity. One is the normal shielded pool. The other is an open twin that nothing protects. A house sniper trades both a few seconds after every score, the way a fast trader would.

So far the sniper has taken $23.23 from the open pools and nothing at all from the shielded ones. Every snipe is a real pm-AMM trade with a signed memo saying what it took, so you can check the numbers against the chain yourself.

You can play the sniper too. When a score leaves the open pool behind, a Snipe button shows up and you get a few seconds before the house sniper fires.

Why the pm-AMM

An order book needs market makers on every game, and there are dozens a night. Constant product curves don't suit prices stuck between 0 and 1, and LMSR makes the house cover a fixed worst case. The pm-AMM is built for outcome tokens, and its liquidity shrinks as the clock runs down, so LP losses stay even across the game. What it can't handle on its own is a sudden jump, like a late three. That's the gap the shield fills.

Things you can try in two minutes

Start with Rewind (vantline.vercel.app/rewind). It takes the last minutes of a real close NBA game, hides the teams, and plays it out as a live devnet market in about five minutes, with the shielded and open pools side by side. A hash of the game goes onchain before trading opens and your browser checks it at the end, so I can't swap the game on you.

You can also watch a live game page and click through to any shield transaction on Solscan, open a player pool where the winners split the pot (on mainnet with real USDC too), or add liquidity to a game and get paid your share of what the shield kept. The first payout of $9.87 is already onchain.

You don't need a wallet. The site makes you a test wallet and funds it with test USDC. Phantom and Solflare work too.

Why Solana

A score, a price move and a receipt in one transaction, a second after the play, for a fraction of a cent. That's what makes the shield possible at all.

What I built during the hackathon

All of it: the ScoreFeed program, the keeper, the shield, the site, Rewind, the Shield Arena, player pools, the liquidity share, Blinks and the embed. I used the pm-AMM SDK as it is.

Honest limits

The keeper compares the two feeds and its key settles the markets, so you are trusting it to do both honestly. Everything it does is public, but it's still trusted, and a dispute process is the next thing I'd build. The repo has a full internal review in docs/AUDIT.md.

Rewind and the Arena stay on test money for good, because the keeper knows how each replayed game ends. Mainnet only has player pools so far, where people stake their own USDC.

Links

Live site: https://vantline.vercel.app
Code: https://github.com/angelraph/vantline
Demo video: https://youtu.be/31t8_wtigyY
ScoreFeed program (devnet): 5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3
pm-AMM program: GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y

Built with the pm-AMM SDK, Anchor, Next.js, Solana web3.js, Blinks and Helius RPC.
