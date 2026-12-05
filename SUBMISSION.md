# Hackathon submission

The entry as submitted to the Solana Perps and Prediction Markets hackathon (PREDICT pm-AMM and Helius tracks), field by field.

## Project name
Vantline

## Short description (280 max)
Live in-game sports markets on Solana. When a team scores, the score and the new pool price land in the same transaction, so fast traders can't drain the pool. No game on? Rewind replays a real NBA finish as a live market, any time of day.

## Full description

### The problem

I like betting during games, and I wanted to do it onchain. The trouble is that live markets on an AMM leak money. Every time someone scores, the pool still shows the old price for a few seconds. Whoever sees the score first buys the cheap side, and that money comes straight out of the liquidity providers' pockets. Nobody wants to provide liquidity into that, which is a big reason in-play betting still lives on centralised books.

I checked how bad it is. I replayed 11 real NBA games from Dec 2 against a $100 pool each. With nothing protecting the pool, a sniper could have taken about $833.

### What Vantline does

Every NBA, NFL and top-league soccer game gets its own market on the PREDICT pm-AMM. It opens automatically before tip-off at the pregame line. You buy home or away, cash out whenever you want, and claim if you win.

The part I'm proudest of is the **score shield**. A keeper reads ESPN and CBS Sports. When a score comes in, it sends one Solana transaction that does three things:

1. writes the new score to ScoreFeed, a small Anchor program I wrote, so anyone can check it
2. moves the pool to the new fair price using fee-free YES/NO swaps
3. adds a memo saying how much value that move kept in the pool

Because the score and the price move together, there's no stale price for anyone to snipe. In the same 11-game replay, about $1,158 stays with the pool instead of $833 walking out. On the live site so far the shield has made 774 moves across 47 games and kept about $976 of test USDC for liquidity providers. Every one of those moves links to its transaction.

Finals need both feeds to agree, then there's a 30-minute window for corrections before the market settles.

### Why the pm-AMM

An order book needs market makers on every game, and there are dozens a night. Constant-product curves don't fit prices stuck between 0 and 1, and they hurt LPs badly at settlement. LMSR makes the house cover a fixed worst case on every market. The pm-AMM is built for outcome tokens: its liquidity shrinks as the clock runs down, so LP losses stay even across the game instead of piling up at the end. What it can't handle alone is a sudden jump, like a late three. That's the gap the shield fills.

### Things you can try in two minutes

- **Rewind** (vantline.vercel.app/rewind). Judges will mostly look during working hours, when nothing is live, so I built this. It takes the last few minutes of a real close NBA game, hides the teams, and plays it out as a real devnet market in about 5 minutes. You trade while baskets move the price, then the game is revealed and you claim. A hash of the game is published before trading opens and your browser checks it at the end, so I can't swap the game afterwards.
- **A live game page.** Watch the price move with the score, and open any shield transaction on Solscan.
- **Player pools.** Anyone can open a pot on a game and others join it. Everyone stakes their own money, the winners split it, and if the pool never starts, everyone is refunded. These are on mainnet with real USDC as well as devnet.
- **Provide liquidity.** Deposit into any game's pool from its page. On devnet, outside liquidity providers get paid their share of what the shield kept. The first payout ($9.87 on KC @ LAR) is onchain.

You don't need a wallet. The site makes you a test wallet in the browser and funds it with test USDC. Phantom and Solflare work too.

### Why Solana

A score, a price move and a memo in one transaction, a second or two after the play, for a fraction of a cent. That's what makes the shield work at all. A Rewind round runs a whole market (open, about 30 price moves, settle, claim) in five minutes. I don't know another chain where that would feel normal.

### What I built during the hackathon

All of it. Vantline started at the beginning of this hackathon: the ScoreFeed program, the keeper, the shield, the site, Rewind, player pools, the liquidity share, Blinks and the embed. I used the pm-AMM SDK as-is and didn't fork it.

### Honest limits

- The keeper compares the two feeds and its key settles markets, so you are trusting it to do both honestly. Everything it does is public and linked, but it's still a trusted keeper. A dispute process is the next thing I'd build.
- Live score updates use whichever feed is fastest. Only finals need both feeds to agree.
- Rewind stays on test money for good, because the keeper knows how each replayed game ends.
- Mainnet only has player pools so far, where people stake their own USDC. I haven't put my own money into mainnet liquidity.

### Links

- Live site: https://vantline.vercel.app
- Code: https://github.com/angelraph/vantline
- Demo video: https://youtu.be/31t8_wtigyY
- ScoreFeed program (devnet): 5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3
- pm-AMM program: GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y

Built with the pm-AMM SDK, Anchor, Next.js, Solana web3.js, Blinks and Helius RPC.
