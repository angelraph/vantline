//! Vantline ScoreFeed
//!
//! An open, on-chain record of live sports scores. A feed authority (the Vantline keeper)
//! posts score updates only after independent off-chain sources agree; the bitmap of agreeing
//! sources is stored with every update and the program enforces a minimum quorum.
//! Updates are strictly sequenced and every update emits a `ScoreUpdated` event, so the full
//! game history can be replayed from transaction logs. Any Solana program or app can read a
//! `Game` account; Vantline uses it to drive and settle pm-AMM markets.

use anchor_lang::prelude::*;

declare_id!("5vNnUes8KDKVAsk3PpVkmhyJF9KBsGKPqwmbAbd62wf3");

pub const STATUS_SCHEDULED: u8 = 0;
pub const STATUS_LIVE: u8 = 1;
pub const STATUS_FINAL: u8 = 2;
pub const STATUS_CANCELLED: u8 = 3;

/// Seconds after `finalize` before the final score is considered settled for resolution.
pub const CHALLENGE_WINDOW_SECS: i64 = 30 * 60;

#[program]
pub mod scorefeed {
    use super::*;

    /// Create the feed config.
    /// `quorum`: min agreeing sources for a live update (1 = fastest source may reprice).
    /// `final_quorum`: min agreeing sources for the final score that settles markets.
    pub fn init_feed(ctx: Context<InitFeed>, quorum: u8, final_quorum: u8) -> Result<()> {
        require!(quorum >= 1 && quorum <= 8, ScoreError::BadQuorum);
        require!(final_quorum >= quorum && final_quorum <= 8, ScoreError::BadQuorum);
        let feed = &mut ctx.accounts.feed;
        feed.authority = ctx.accounts.authority.key();
        feed.quorum = quorum;
        feed.final_quorum = final_quorum;
        feed.games = 0;
        feed.updates = 0;
        feed.bump = ctx.bumps.feed;
        Ok(())
    }

    pub fn set_quorum(ctx: Context<AdminFeed>, quorum: u8, final_quorum: u8) -> Result<()> {
        require!(quorum >= 1 && quorum <= 8, ScoreError::BadQuorum);
        require!(final_quorum >= quorum && final_quorum <= 8, ScoreError::BadQuorum);
        ctx.accounts.feed.quorum = quorum;
        ctx.accounts.feed.final_quorum = final_quorum;
        Ok(())
    }

    /// Register a game. `game_id` is the provider event id (e.g. the ESPN event id).
    pub fn init_game(ctx: Context<InitGame>, args: InitGameArgs) -> Result<()> {
        let g = &mut ctx.accounts.game;
        g.feed = ctx.accounts.feed.key();
        g.game_id = args.game_id;
        g.sport = args.sport;
        g.home = args.home;
        g.away = args.away;
        g.start_ts = args.start_ts;
        g.home_spread_x10 = args.home_spread_x10;
        g.market = Pubkey::default();
        g.seq = 0;
        g.status = STATUS_SCHEDULED;
        g.bump = ctx.bumps.game;
        let feed = &mut ctx.accounts.feed;
        feed.games = feed.games.saturating_add(1);
        emit!(GameCreated { game: g.key(), game_id: g.game_id, sport: g.sport, home: g.home, away: g.away, start_ts: g.start_ts });
        Ok(())
    }

    /// Link the pm-AMM market that settles on this game.
    pub fn set_market(ctx: Context<AdminGame>, market: Pubkey) -> Result<()> {
        ctx.accounts.game.market = market;
        Ok(())
    }

    /// Post a verified score. `seq` must be exactly last + 1.
    pub fn post_update(ctx: Context<AdminGame>, args: ScoreArgs) -> Result<()> {
        let feed = &mut ctx.accounts.feed;
        let g = &mut ctx.accounts.game;
        require!(g.status != STATUS_FINAL && g.status != STATUS_CANCELLED, ScoreError::GameClosed);
        require!(args.seq == g.seq.checked_add(1).ok_or(ScoreError::Overflow)?, ScoreError::BadSequence);
        require!(args.status == STATUS_SCHEDULED || args.status == STATUS_LIVE, ScoreError::BadStatus);
        require!((args.sources as u32).count_ones() >= feed.quorum as u32, ScoreError::NoQuorum);
        require!(args.fair_bps <= 10_000, ScoreError::BadPrice);
        // Scores may be corrected downward by officials (rare), so no monotonic check here;
        // every change is sequenced and logged. Period never goes backwards.
        require!(args.period >= g.period, ScoreError::BadPeriod);

        let now = Clock::get()?.unix_timestamp;
        g.seq = args.seq;
        g.status = args.status;
        g.period = args.period;
        g.clock_ms = args.clock_ms;
        g.home_score = args.home_score;
        g.away_score = args.away_score;
        g.fair_bps = args.fair_bps;
        g.sources = args.sources;
        g.updated_ts = now;
        feed.updates = feed.updates.saturating_add(1);

        emit!(ScoreUpdated {
            game: g.key(),
            game_id: g.game_id,
            seq: g.seq,
            period: g.period,
            clock_ms: g.clock_ms,
            home_score: g.home_score,
            away_score: g.away_score,
            fair_bps: g.fair_bps,
            sources: g.sources,
            ts: now,
        });
        Ok(())
    }

    /// Mark the game final. Opens the challenge window; settlement is valid after it.
    pub fn finalize(ctx: Context<AdminGame>, args: FinalArgs) -> Result<()> {
        let feed = &ctx.accounts.feed;
        let g = &mut ctx.accounts.game;
        require!(g.status != STATUS_FINAL && g.status != STATUS_CANCELLED, ScoreError::GameClosed);
        require!(args.seq == g.seq.checked_add(1).ok_or(ScoreError::Overflow)?, ScoreError::BadSequence);
        require!((args.sources as u32).count_ones() >= feed.final_quorum as u32, ScoreError::NoQuorum);
        require!(g.can_tie() || args.home_score != args.away_score, ScoreError::TiedFinal);

        let now = Clock::get()?.unix_timestamp;
        g.seq = args.seq;
        g.status = STATUS_FINAL;
        g.clock_ms = 0;
        g.home_score = args.home_score;
        g.away_score = args.away_score;
        g.fair_bps = if args.home_score > args.away_score { 10_000 } else { 0 };
        g.sources = args.sources;
        g.updated_ts = now;
        g.final_ts = now;
        emit!(GameFinal {
            game: g.key(),
            game_id: g.game_id,
            seq: g.seq,
            home_score: g.home_score,
            away_score: g.away_score,
            home_won: g.home_score > g.away_score,
            settles_at: now + CHALLENGE_WINDOW_SECS,
        });
        Ok(())
    }

    /// Correct a final score inside the challenge window (e.g. a stat correction).
    pub fn correct_final(ctx: Context<AdminGame>, args: FinalArgs) -> Result<()> {
        let feed = &ctx.accounts.feed;
        let g = &mut ctx.accounts.game;
        require!(g.status == STATUS_FINAL, ScoreError::NotFinal);
        let now = Clock::get()?.unix_timestamp;
        require!(now < g.final_ts + CHALLENGE_WINDOW_SECS, ScoreError::WindowClosed);
        require!(args.seq == g.seq.checked_add(1).ok_or(ScoreError::Overflow)?, ScoreError::BadSequence);
        require!((args.sources as u32).count_ones() >= feed.final_quorum as u32, ScoreError::NoQuorum);
        require!(g.can_tie() || args.home_score != args.away_score, ScoreError::TiedFinal);
        g.seq = args.seq;
        g.home_score = args.home_score;
        g.away_score = args.away_score;
        g.fair_bps = if args.home_score > args.away_score { 10_000 } else { 0 };
        g.sources = args.sources;
        g.updated_ts = now;
        g.final_ts = now; // restart the window
        emit!(GameFinal {
            game: g.key(),
            game_id: g.game_id,
            seq: g.seq,
            home_score: g.home_score,
            away_score: g.away_score,
            home_won: g.home_score > g.away_score,
            settles_at: now + CHALLENGE_WINDOW_SECS,
        });
        Ok(())
    }

    /// Postponed / cancelled game.
    pub fn cancel(ctx: Context<AdminGame>) -> Result<()> {
        let g = &mut ctx.accounts.game;
        require!(g.status != STATUS_FINAL, ScoreError::GameClosed);
        g.status = STATUS_CANCELLED;
        g.updated_ts = Clock::get()?.unix_timestamp;
        Ok(())
    }
}

// ---------------- accounts ----------------

#[account]
#[derive(InitSpace)]
pub struct Feed {
    pub authority: Pubkey,
    pub quorum: u8,
    pub final_quorum: u8,
    pub games: u64,
    pub updates: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Game {
    pub feed: Pubkey,
    pub game_id: u64,
    /// 0 = NBA, 1 = NFL, 2 = Premier League, 3 = La Liga, 4 = Serie A, 5 = Bundesliga,
    /// 6 = Ligue 1, 7 = Champions League
    pub sport: u8,
    pub home: [u8; 4],
    pub away: [u8; 4],
    pub start_ts: i64,
    /// Pregame home line x10 (sportsbook convention: -35 = home favoured by 3.5).
    pub home_spread_x10: i16,
    pub market: Pubkey,
    pub seq: u32,
    pub status: u8,
    pub period: u8,
    pub clock_ms: u32,
    pub home_score: u16,
    pub away_score: u16,
    /// Fair home-win probability at this update, bps.
    pub fair_bps: u16,
    /// Bitmap of sources that agreed on this update.
    pub sources: u8,
    pub updated_ts: i64,
    pub final_ts: i64,
    pub bump: u8,
}

impl Game {
    /// Basketball plays on until someone wins. A draw anywhere else is final, and not a home win.
    pub fn can_tie(&self) -> bool {
        self.sport != 0
    }

    pub fn settled(&self, now: i64) -> bool {
        self.status == STATUS_FINAL && now >= self.final_ts + CHALLENGE_WINDOW_SECS
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitGameArgs {
    pub game_id: u64,
    pub sport: u8,
    pub home: [u8; 4],
    pub away: [u8; 4],
    pub start_ts: i64,
    pub home_spread_x10: i16,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct ScoreArgs {
    pub seq: u32,
    pub status: u8,
    pub period: u8,
    pub clock_ms: u32,
    pub home_score: u16,
    pub away_score: u16,
    pub fair_bps: u16,
    pub sources: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct FinalArgs {
    pub seq: u32,
    pub home_score: u16,
    pub away_score: u16,
    pub sources: u8,
}

#[derive(Accounts)]
pub struct InitFeed<'info> {
    #[account(init, payer = authority, space = 8 + Feed::INIT_SPACE, seeds = [b"feed", authority.key().as_ref()], bump)]
    pub feed: Account<'info, Feed>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminFeed<'info> {
    #[account(mut, has_one = authority)]
    pub feed: Account<'info, Feed>,
    pub authority: Signer<'info>,
}

#[derive(Accounts)]
#[instruction(args: InitGameArgs)]
pub struct InitGame<'info> {
    #[account(mut, has_one = authority)]
    pub feed: Account<'info, Feed>,
    #[account(init, payer = authority, space = 8 + Game::INIT_SPACE,
        seeds = [b"game", feed.key().as_ref(), &args.game_id.to_le_bytes()], bump)]
    pub game: Account<'info, Game>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminGame<'info> {
    #[account(mut, has_one = authority)]
    pub feed: Account<'info, Feed>,
    #[account(mut, has_one = feed)]
    pub game: Account<'info, Game>,
    pub authority: Signer<'info>,
}

// ---------------- events ----------------

#[event]
pub struct GameCreated {
    pub game: Pubkey,
    pub game_id: u64,
    pub sport: u8,
    pub home: [u8; 4],
    pub away: [u8; 4],
    pub start_ts: i64,
}

#[event]
pub struct ScoreUpdated {
    pub game: Pubkey,
    pub game_id: u64,
    pub seq: u32,
    pub period: u8,
    pub clock_ms: u32,
    pub home_score: u16,
    pub away_score: u16,
    pub fair_bps: u16,
    pub sources: u8,
    pub ts: i64,
}

#[event]
pub struct GameFinal {
    pub game: Pubkey,
    pub game_id: u64,
    pub seq: u32,
    pub home_score: u16,
    pub away_score: u16,
    pub home_won: bool,
    pub settles_at: i64,
}

#[error_code]
pub enum ScoreError {
    #[msg("Quorum must be between 1 and 8")]
    BadQuorum,
    #[msg("Sequence must be exactly last + 1")]
    BadSequence,
    #[msg("Not enough agreeing sources")]
    NoQuorum,
    #[msg("Game is final or cancelled")]
    GameClosed,
    #[msg("Invalid status for this instruction")]
    BadStatus,
    #[msg("Period cannot go backwards")]
    BadPeriod,
    #[msg("Price must be <= 10000 bps")]
    BadPrice,
    #[msg("A basketball final cannot be tied")]
    TiedFinal,
    #[msg("Game is not final")]
    NotFinal,
    #[msg("Challenge window has closed")]
    WindowClosed,
    #[msg("Arithmetic overflow")]
    Overflow,
}
