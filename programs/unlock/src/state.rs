use anchor_lang::prelude::*;

use crate::guard::MintRules;

/// One pre-IPO token and the listed stock it converts into.
#[account]
#[derive(InitSpace)]
pub struct Market {
    pub admin: Pubkey,
    /// The pre-IPO token (Token-2022).
    pub pre_mint: Pubkey,
    /// The quote token the lock is paid in (USDC).
    pub quote_mint: Pubkey,
    /// Phoenix perp market for the listed stock.
    pub phoenix_asset_id: u64,
    pub phoenix_symbol: [u8; 16],
    pub perp_asset_map: Pubkey,
    /// price in USD = ticks / tick_scale.
    pub tick_scale: u64,
    /// 1 base lot = 10^-base_lot_decimals shares.
    pub base_lot_decimals: u8,
    /// Listed shares per UI pre-IPO token, 1e6 fixed point (1.0 = 1_000_000).
    pub ratio_e6: u64,
    /// When the underlying shares unlock and convert.
    pub unlock_ts: i64,
    pub locks_opened: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum Mode {
    /// Buy the pre-IPO token and short the listed stock.
    Open,
    /// Short against pre-IPO tokens the wallet already holds.
    HedgeHeld,
    /// Sell or convert back and buy back the short.
    Unwind,
}

/// The balances seen by `begin`, compared by `commit` in the same transaction.
#[account]
#[derive(InitSpace)]
pub struct Pending {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub mode: Mode,
    pub pre: u64,
    pub quote: u64,
    pub position_lots: i64,
    pub collateral: i64,
    pub rules: MintRules,
    pub max_fee_bps: u16,
    pub bump: u8,
}

/// An on-chain receipt for a locked gap: what was bought, what was shorted, at what prices.
#[account]
#[derive(InitSpace)]
pub struct Lock {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub id: u64,
    pub mode: Mode,
    /// Pre-IPO tokens received (raw units, after the issuer's transfer fee).
    pub pre_raw: u64,
    /// Listed-share equivalent of those tokens, 1e9 fixed point.
    pub shares_e9: u64,
    /// USDC paid for them (0 for HedgeHeld).
    pub cost_usdc: u64,
    /// Phoenix mark of the listed stock at open, micro-USD.
    pub ref_price_micro: u64,
    /// The gap locked, in basis points of the listed value.
    pub gap_bps: u16,
    /// Short opened on Phoenix, base lots.
    pub short_lots: u64,
    pub rules: MintRules,
    pub opened_at: i64,
    pub unlock_ts: i64,
    /// Filled in on unwind.
    pub closed_at: i64,
    pub proceeds_usdc: u64,
    /// Change in Phoenix collateral over the lock's life (realized short PnL, fees, funding), micro-USDC.
    pub hedge_pnl: i64,
    pub open_collateral: i64,
    pub bump: u8,
}
