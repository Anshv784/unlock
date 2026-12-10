//! The Guard: read the issuer's live Token-2022 rules before money moves.

use anchor_lang::prelude::*;
use spl_token_2022_interface::{
    extension::{
        pausable::PausableConfig, scaled_ui_amount::ScaledUiAmountConfig, transfer_fee::TransferFeeConfig,
        BaseStateWithExtensions, StateWithExtensions,
    },
    state::Mint,
};

use crate::errors::UnlockError;

pub const TOKEN_PROGRAM: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const TOKEN_2022_PROGRAM: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

/// What the Guard saw on the mint. Stored on the lock as evidence.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace)]
pub struct MintRules {
    pub decimals: u8,
    pub fee_bps: u16,
    pub paused: bool,
    /// Effective UI multiplier right now, as 1e9 fixed point.
    pub multiplier_e9: u64,
}

pub fn read_mint(mint: &AccountInfo, now: i64, epoch: u64) -> Result<MintRules> {
    require_keys_eq!(*mint.owner, TOKEN_2022_PROGRAM, UnlockError::WrongTokenAccount);
    let data = mint.try_borrow_data()?;
    let st = StateWithExtensions::<Mint>::unpack(&data).map_err(|_| UnlockError::WrongTokenAccount)?;
    let mut r = MintRules { decimals: st.base.decimals, multiplier_e9: 1_000_000_000, ..Default::default() };
    if let Ok(fee) = st.get_extension::<TransferFeeConfig>() {
        r.fee_bps = u16::from(fee.get_epoch_fee(epoch).transfer_fee_basis_points);
    }
    if let Ok(p) = st.get_extension::<PausableConfig>() {
        r.paused = bool::from(p.paused);
    }
    if let Ok(s) = st.get_extension::<ScaledUiAmountConfig>() {
        let m: f64 = if now >= i64::from(s.new_multiplier_effective_timestamp) { s.new_multiplier.into() } else { s.multiplier.into() };
        r.multiplier_e9 = (m * 1e9).round() as u64;
    }
    Ok(r)
}

/// Fails the whole transaction when the issuer's rules moved past the user's limits.
pub fn enforce(r: &MintRules, max_fee_bps: u16, multiplier_e9: u64) -> Result<()> {
    require!(!r.paused, UnlockError::IssuerPaused);
    require!(r.fee_bps <= max_fee_bps, UnlockError::FeeAboveLimit);
    require!(r.multiplier_e9 == multiplier_e9, UnlockError::UnitsChanged);
    Ok(())
}

/// Balance of a token account, after checking its program, mint and owner.
pub fn balance(acc: &AccountInfo, mint: &Pubkey, owner: &Pubkey) -> Result<u64> {
    require!(*acc.owner == TOKEN_PROGRAM || *acc.owner == TOKEN_2022_PROGRAM, UnlockError::WrongTokenAccount);
    let d = acc.try_borrow_data()?;
    require!(d.len() >= 165, UnlockError::WrongTokenAccount);
    require!(&d[0..32] == mint.as_ref(), UnlockError::WrongTokenAccount);
    require!(&d[32..64] == owner.as_ref(), UnlockError::WrongTokenAccount);
    require!(d[108] != 2, UnlockError::AccountFrozen);
    Ok(u64::from_le_bytes(d[64..72].try_into().unwrap()))
}
