use anchor_lang::prelude::*;

#[error_code]
pub enum UnlockError {
    #[msg("Guard: the issuer's transfer fee is above your limit")]
    FeeAboveLimit,
    #[msg("Guard: the issuer has paused this token")]
    IssuerPaused,
    #[msg("Guard: the token's unit multiplier changed since your quote")]
    UnitsChanged,
    #[msg("Guard: this token account is frozen")]
    AccountFrozen,
    #[msg("The pre-IPO gap is below your minimum")]
    GapTooSmall,
    #[msg("The short does not match the shares you bought")]
    HedgeMismatch,
    #[msg("The Phoenix price is too old")]
    StalePrice,
    #[msg("Not a Phoenix account, or the layout is unexpected")]
    BadPhoenixAccount,
    #[msg("That Phoenix account belongs to someone else")]
    NotYourPhoenixAccount,
    #[msg("Wrong Phoenix market for this token")]
    WrongPhoenixMarket,
    #[msg("A begin must be followed by a commit in the same transaction")]
    MissingCommit,
    #[msg("Wrong token account")]
    WrongTokenAccount,
    #[msg("Nothing was traded")]
    NothingTraded,
    #[msg("This lock is already closed")]
    LockClosed,
    #[msg("Bad arguments")]
    BadArgs,
    #[msg("Math overflow")]
    Overflow,
}
