//! Read-only views over two Phoenix perpetuals accounts, by byte offset.
//!
//! Layouts follow Ellipsis Labs' `phoenix-rise` account crate (rust/accounts):
//! - PerpAssetMap: a 48-byte header, then 1,024 entries of 1,584 bytes indexed by
//!   asset id. Each entry is a 16-byte symbol, then a `PriceComponent`
//!   (16-byte sequence number, then `MarkPrice`, whose first field is the price
//!   as `TicksAtSlot { slot: u64, ticks: u64 }`).
//! - Trader: a 224-byte header (authority at 56, `quote_lot_collateral: i64` at
//!   88), a 16-byte position-map header (`len: u64` at 224), then 40-byte
//!   entries from 240: `asset_id: u64`, `base_lot_position: i64`, ...
//!
//! We copy no Phoenix code: these are plain reads, and every read checks the
//! owner program and the bounds first.

use anchor_lang::prelude::*;

use crate::errors::UnlockError;

/// Phoenix perpetuals program (mainnet).
pub const PHOENIX_PROGRAM: Pubkey = pubkey!("EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih");

const MAP_HEADER: usize = 48;
const MAP_ENTRY: usize = 1_584;
const MAP_ASSETS: usize = 1_024;
pub const MAP_LEN: usize = MAP_HEADER + MAP_ASSETS * MAP_ENTRY;

const TRADER_AUTHORITY: usize = 56;
const TRADER_COLLATERAL: usize = 88;
const TRADER_POS_LEN: usize = 224;
const TRADER_POS_START: usize = 240;
const TRADER_POS_ENTRY: usize = 40;

fn u64_at(d: &[u8], o: usize) -> Result<u64> {
    let b = d.get(o..o + 8).ok_or(UnlockError::BadPhoenixAccount)?;
    Ok(u64::from_le_bytes(b.try_into().unwrap()))
}

fn i64_at(d: &[u8], o: usize) -> Result<i64> {
    Ok(u64_at(d, o)? as i64)
}

/// Mark price of one Phoenix market: (ticks, slot it was set).
pub fn mark_price(map: &AccountInfo, asset_id: u64, symbol: &[u8; 16]) -> Result<(u64, u64)> {
    require_keys_eq!(*map.owner, PHOENIX_PROGRAM, UnlockError::BadPhoenixAccount);
    let d = map.try_borrow_data()?;
    require!(d.len() == MAP_LEN, UnlockError::BadPhoenixAccount);
    require!((asset_id as usize) < MAP_ASSETS, UnlockError::BadPhoenixAccount);
    let e = MAP_HEADER + asset_id as usize * MAP_ENTRY;
    require!(&d[e..e + 16] == symbol, UnlockError::WrongPhoenixMarket);
    let slot = u64_at(&d, e + 32)?;
    let ticks = u64_at(&d, e + 40)?;
    require!(ticks > 0, UnlockError::StalePrice);
    Ok((ticks, slot))
}

/// What a trader account holds in one market.
#[derive(Clone, Copy, Default)]
pub struct TraderView {
    /// Signed position in base lots (negative = short).
    pub position_lots: i64,
    /// Free collateral in quote lots (Phoenix quote lots are 1e-6 USDC).
    pub collateral: i64,
}

pub fn trader(acc: &AccountInfo, authority: &Pubkey, asset_id: u64) -> Result<TraderView> {
    require_keys_eq!(*acc.owner, PHOENIX_PROGRAM, UnlockError::BadPhoenixAccount);
    let d = acc.try_borrow_data()?;
    let auth = d.get(TRADER_AUTHORITY..TRADER_AUTHORITY + 32).ok_or(UnlockError::BadPhoenixAccount)?;
    require!(auth == authority.as_ref(), UnlockError::NotYourPhoenixAccount);
    let collateral = i64_at(&d, TRADER_COLLATERAL)?;
    let len = u64_at(&d, TRADER_POS_LEN)? as usize;
    let mut position_lots = 0;
    for i in 0..len {
        let o = TRADER_POS_START + i * TRADER_POS_ENTRY;
        if u64_at(&d, o)? == asset_id {
            position_lots = i64_at(&d, o + 8)?;
            break;
        }
    }
    Ok(TraderView { position_lots, collateral })
}
