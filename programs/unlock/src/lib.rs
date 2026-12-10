//! Unlock: lock the pre-IPO conversion gap.
//!
//! A lock is one transaction with the user's own legs between our two instructions:
//!
//!   begin  → Jupiter swap (buy the pre-IPO token) → Phoenix market order (short the stock) → commit
//!
//! `begin` runs the Guard on the pre-IPO mint (fee, pause, unit multiplier) and
//! snapshots the wallet and the Phoenix account. `commit` measures what really
//! changed, checks the gap against the Phoenix mark and the short against the
//! shares bought, then writes a `Lock` receipt. If anything is off, the whole
//! transaction reverts, swap and short included. The program never holds funds.

use anchor_lang::prelude::*;
use solana_instructions_sysvar as ix_sysvar;
use anchor_lang::Discriminator;

pub mod errors;
pub mod guard;
pub mod phoenix;
pub mod state;

use errors::UnlockError;
use state::*;

declare_id!("AYuhA265tXjxEz7ruTdqhyUiacivny7Xx34McGG3ZYBs");

/// The Phoenix mark must be at most this many slots old (~60 s).
const MAX_PRICE_AGE_SLOTS: u64 = 150;

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct MarketArgs {
    pub phoenix_asset_id: u64,
    pub phoenix_symbol: [u8; 16],
    pub tick_scale: u64,
    pub base_lot_decimals: u8,
    pub ratio_e6: u64,
    pub unlock_ts: i64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct BeginArgs {
    pub mode: Mode,
    /// Guard limits the user signed: the highest fee they accept and the multiplier they were quoted.
    pub max_fee_bps: u16,
    pub multiplier_e9: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CommitArgs {
    pub lock_id: u64,
    /// Open: the smallest gap to accept. A pre-signed order sets its target here.
    pub min_gap_bps: u16,
    /// How far the short may differ from the shares, in bps (lot rounding).
    pub hedge_tolerance_bps: u16,
}

#[program]
pub mod unlock {
    use super::*;

    pub fn init_market(ctx: Context<InitMarket>, args: MarketArgs) -> Result<()> {
        require!(args.tick_scale > 0 && args.ratio_e6 > 0 && args.base_lot_decimals <= 9, UnlockError::BadArgs);
        let m = &mut ctx.accounts.market;
        m.admin = ctx.accounts.admin.key();
        m.pre_mint = ctx.accounts.pre_mint.key();
        m.quote_mint = ctx.accounts.quote_mint.key();
        m.perp_asset_map = ctx.accounts.perp_asset_map.key();
        m.locks_opened = 0;
        m.bump = ctx.bumps.market;
        apply(m, args);
        Ok(())
    }

    /// Unlock dates move, splits happen: the admin can update the market's terms. It never touches funds.
    pub fn update_market(ctx: Context<UpdateMarket>, args: MarketArgs) -> Result<()> {
        require!(args.tick_scale > 0 && args.ratio_e6 > 0 && args.base_lot_decimals <= 9, UnlockError::BadArgs);
        apply(&mut ctx.accounts.market, args);
        Ok(())
    }

    pub fn begin(ctx: Context<Begin>, args: BeginArgs) -> Result<()> {
        let clock = Clock::get()?;
        let a = &ctx.accounts;
        let m = &a.market;

        // 1. The Guard. Opening is refused when the issuer's rules moved; an exit is never blocked.
        let rules = guard::read_mint(&a.pre_mint, clock.unix_timestamp, clock.epoch)?;
        if args.mode != Mode::Unwind {
            guard::enforce(&rules, args.max_fee_bps, args.multiplier_e9)?;
        }

        // 2. A commit for this wallet must come later in this transaction.
        require_commit_follows(&a.instructions, &a.user.key())?;

        // 3. Snapshot.
        let user = a.user.key();
        let market = m.key();
        let t = phoenix::trader(&a.phoenix_trader, &user, m.phoenix_asset_id)?;
        let pre = guard::balance(&a.user_pre, &m.pre_mint, &user)?;
        let quote = guard::balance(&a.user_quote, &m.quote_mint, &user)?;
        let p = &mut ctx.accounts.pending;
        p.owner = user;
        p.market = market;
        p.mode = args.mode;
        p.pre = pre;
        p.quote = quote;
        p.position_lots = t.position_lots;
        p.collateral = t.collateral;
        p.rules = rules;
        p.max_fee_bps = args.max_fee_bps;
        p.bump = ctx.bumps.pending;
        Ok(())
    }

    pub fn commit(ctx: Context<Commit>, args: CommitArgs) -> Result<()> {
        let clock = Clock::get()?;
        let a = &ctx.accounts;
        let m = &a.market;
        let p = &a.pending;
        let user = a.user.key();
        require!(p.mode != Mode::Unwind, UnlockError::BadArgs);

        // The rules must still hold after the swap (a fee change can't sneak in mid-transaction either).
        let rules = guard::read_mint(&a.pre_mint, clock.unix_timestamp, clock.epoch)?;
        guard::enforce(&rules, p.max_fee_bps, p.rules.multiplier_e9)?;

        let pre_now = guard::balance(&a.user_pre, &m.pre_mint, &user)?;
        let quote_now = guard::balance(&a.user_quote, &m.quote_mint, &user)?;
        let t = phoenix::trader(&a.phoenix_trader, &user, m.phoenix_asset_id)?;
        let (ticks, slot) = phoenix::mark_price(&a.perp_asset_map, m.phoenix_asset_id, &m.phoenix_symbol)?;
        require!(clock.slot.saturating_sub(slot) <= MAX_PRICE_AGE_SLOTS, UnlockError::StalePrice);
        let ref_micro = mul_div(ticks as u128, 1_000_000, m.tick_scale as u128)?;

        // The short opened in this transaction (positions are negative when short).
        let shorted = p.position_lots.checked_sub(t.position_lots).ok_or(UnlockError::Overflow)?;
        require!(shorted > 0, UnlockError::NothingTraded);
        let shorted = shorted as u64;
        let short_e9 = (shorted as u128) * 10u128.pow(9 - m.base_lot_decimals as u32);

        let (pre_raw, cost, shares_e9, gap_bps) = match p.mode {
            Mode::Open => {
                let got = pre_now.checked_sub(p.pre).ok_or(UnlockError::NothingTraded)?;
                let paid = p.quote.checked_sub(quote_now).ok_or(UnlockError::NothingTraded)?;
                require!(got > 0 && paid > 0, UnlockError::NothingTraded);
                let shares = shares_e9(got, &rules, m)?;
                // Listed value of what was bought, in micro-USD (USDC has 6 decimals).
                let value = mul_div(shares, ref_micro, 1_000_000_000)?;
                require!(value > paid as u128, UnlockError::GapTooSmall);
                let gap = ((value - paid as u128) * 10_000 / value) as u16;
                require!(gap >= args.min_gap_bps, UnlockError::GapTooSmall);
                (got, paid, shares, gap)
            }
            _ => {
                // Hedge what's already held: the short may not exceed the holding.
                let shares = shares_e9(pre_now, &rules, m)?;
                require!(short_e9 <= shares + shares * args.hedge_tolerance_bps as u128 / 10_000, UnlockError::HedgeMismatch);
                (pre_now, 0, short_e9, 0)
            }
        };
        let (mode, pending_collateral, unlock_ts, market) = (p.mode, p.collateral, m.unlock_ts, m.key());
        let diff = shares_e9.abs_diff(short_e9);
        require!(diff * 10_000 <= shares_e9 * args.hedge_tolerance_bps as u128, UnlockError::HedgeMismatch);

        let l = &mut ctx.accounts.lock;
        l.owner = user;
        l.market = market;
        l.id = args.lock_id;
        l.mode = mode;
        l.pre_raw = pre_raw;
        l.shares_e9 = u64::try_from(shares_e9).map_err(|_| UnlockError::Overflow)?;
        l.cost_usdc = cost;
        l.ref_price_micro = u64::try_from(ref_micro).map_err(|_| UnlockError::Overflow)?;
        l.gap_bps = gap_bps;
        l.short_lots = shorted;
        l.rules = rules;
        l.opened_at = clock.unix_timestamp;
        l.unlock_ts = unlock_ts;
        l.open_collateral = t.collateral;
        l.hedge_pnl = t.collateral - pending_collateral;
        l.bump = ctx.bumps.lock;
        ctx.accounts.market.locks_opened += 1;

        emit!(Locked {
            owner: user,
            lock: l.key(),
            shares_e9: l.shares_e9,
            cost_usdc: cost,
            ref_price_micro: l.ref_price_micro,
            gap_bps,
            short_lots: shorted,
            fee_bps: rules.fee_bps,
        });
        Ok(())
    }

    /// Close a lock: the user's legs (sell or convert, buy back the short) sit between `begin(Unwind)` and this.
    pub fn commit_unwind(ctx: Context<CommitUnwind>) -> Result<()> {
        let clock = Clock::get()?;
        let a = &ctx.accounts;
        let m = &a.market;
        let p = &a.pending;
        let user = a.user.key();
        require!(p.mode == Mode::Unwind, UnlockError::BadArgs);
        require!(a.lock.closed_at == 0, UnlockError::LockClosed);

        let quote_now = guard::balance(&a.user_quote, &m.quote_mint, &user)?;
        let t = phoenix::trader(&a.phoenix_trader, &user, m.phoenix_asset_id)?;
        let covered = t.position_lots.checked_sub(p.position_lots).ok_or(UnlockError::Overflow)?;
        require!(covered > 0, UnlockError::NothingTraded);

        let (proceeds, dcoll) = (quote_now.saturating_sub(p.quote), t.collateral - p.collateral);
        let l = &mut ctx.accounts.lock;
        l.closed_at = clock.unix_timestamp;
        l.proceeds_usdc = proceeds;
        l.hedge_pnl += dcoll;
        emit!(Unlocked { owner: user, lock: l.key(), proceeds_usdc: l.proceeds_usdc, hedge_pnl: l.hedge_pnl });
        Ok(())
    }
}

fn apply(m: &mut Market, a: MarketArgs) {
    m.phoenix_asset_id = a.phoenix_asset_id;
    m.phoenix_symbol = a.phoenix_symbol;
    m.tick_scale = a.tick_scale;
    m.base_lot_decimals = a.base_lot_decimals;
    m.ratio_e6 = a.ratio_e6;
    m.unlock_ts = a.unlock_ts;
}

fn mul_div(a: u128, b: u128, c: u128) -> Result<u128> {
    a.checked_mul(b).and_then(|x| x.checked_div(c)).ok_or_else(|| UnlockError::Overflow.into())
}

/// Listed-share equivalent of raw pre-IPO units: raw × multiplier ÷ 10^decimals × ratio, in 1e9 fixed point.
fn shares_e9(raw: u64, r: &guard::MintRules, m: &Market) -> Result<u128> {
    let ui_e9 = mul_div(raw as u128, r.multiplier_e9 as u128, 10u128.pow(r.decimals as u32))?;
    mul_div(ui_e9, m.ratio_e6 as u128, 1_000_000)
}

/// Scan the rest of the transaction for this program's commit, signed by the same wallet.
fn require_commit_follows(ixs: &AccountInfo, user: &Pubkey) -> Result<()> {
    let here = ix_sysvar::load_current_index_checked(ixs)? as usize;
    let mut i = here + 1;
    while let Ok(ix) = ix_sysvar::load_instruction_at_checked(i, ixs) {
        if ix.program_id == crate::ID
            && (ix.data.starts_with(instruction::Commit::DISCRIMINATOR) || ix.data.starts_with(instruction::CommitUnwind::DISCRIMINATOR))
            && ix.accounts.first().map(|a| a.pubkey == *user).unwrap_or(false)
        {
            return Ok(());
        }
        i += 1;
    }
    err!(UnlockError::MissingCommit)
}

#[event]
pub struct Locked {
    pub owner: Pubkey,
    pub lock: Pubkey,
    pub shares_e9: u64,
    pub cost_usdc: u64,
    pub ref_price_micro: u64,
    pub gap_bps: u16,
    pub short_lots: u64,
    pub fee_bps: u16,
}

#[event]
pub struct Unlocked {
    pub owner: Pubkey,
    pub lock: Pubkey,
    pub proceeds_usdc: u64,
    pub hedge_pnl: i64,
}

#[derive(Accounts)]
pub struct InitMarket<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Market::INIT_SPACE, seeds = [b"market", pre_mint.key().as_ref()], bump)]
    pub market: Account<'info, Market>,
    /// CHECK: the pre-IPO mint; its rules are read by the Guard on every lock.
    #[account(owner = guard::TOKEN_2022_PROGRAM)]
    pub pre_mint: UncheckedAccount<'info>,
    /// CHECK: the quote mint (USDC).
    pub quote_mint: UncheckedAccount<'info>,
    /// CHECK: Phoenix's PerpAssetMap; owner and size are checked on every read.
    #[account(owner = phoenix::PHOENIX_PROGRAM)]
    pub perp_asset_map: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateMarket<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin)]
    pub market: Account<'info, Market>,
}

#[derive(Accounts)]
pub struct Begin<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(has_one = pre_mint)]
    pub market: Account<'info, Market>,
    #[account(init, payer = user, space = 8 + Pending::INIT_SPACE, seeds = [b"pending", user.key().as_ref()], bump)]
    pub pending: Account<'info, Pending>,
    /// CHECK: read by the Guard.
    pub pre_mint: UncheckedAccount<'info>,
    /// CHECK: the user's pre-IPO token account; mint and owner checked.
    pub user_pre: UncheckedAccount<'info>,
    /// CHECK: the user's USDC account; mint and owner checked.
    pub user_quote: UncheckedAccount<'info>,
    /// CHECK: the user's Phoenix trader account; owner and authority checked.
    pub phoenix_trader: UncheckedAccount<'info>,
    /// CHECK: instructions sysvar.
    #[account(address = ix_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(args: CommitArgs)]
pub struct Commit<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(mut, has_one = pre_mint, has_one = perp_asset_map)]
    pub market: Account<'info, Market>,
    #[account(mut, close = user, seeds = [b"pending", user.key().as_ref()], bump = pending.bump, has_one = market)]
    pub pending: Account<'info, Pending>,
    #[account(init, payer = user, space = 8 + Lock::INIT_SPACE, seeds = [b"lock", user.key().as_ref(), &args.lock_id.to_le_bytes()], bump)]
    pub lock: Account<'info, Lock>,
    /// CHECK: read by the Guard again.
    pub pre_mint: UncheckedAccount<'info>,
    /// CHECK: mint and owner checked.
    pub user_pre: UncheckedAccount<'info>,
    /// CHECK: mint and owner checked.
    pub user_quote: UncheckedAccount<'info>,
    /// CHECK: owner and authority checked.
    pub phoenix_trader: UncheckedAccount<'info>,
    /// CHECK: owner, size and symbol checked.
    pub perp_asset_map: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CommitUnwind<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    pub market: Account<'info, Market>,
    #[account(mut, close = user, seeds = [b"pending", user.key().as_ref()], bump = pending.bump, has_one = market)]
    pub pending: Account<'info, Pending>,
    #[account(mut, has_one = market, constraint = lock.owner == user.key() @ UnlockError::BadArgs)]
    pub lock: Account<'info, Lock>,
    /// CHECK: mint and owner checked.
    pub user_quote: UncheckedAccount<'info>,
    /// CHECK: owner and authority checked.
    pub phoenix_trader: UncheckedAccount<'info>,
}
