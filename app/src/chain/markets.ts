// The pre-IPO tokens Unlock covers: each one converts into a listed stock that Phoenix lists as a perp.
// CoinGecko ids drive every number on the screen; mints and Phoenix ids drive the transaction.

export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const PERP_ASSET_MAP = "2nHGAaEw3D5dd4hVueaUNoygkQFmoeKqRQWnSPqSMFUC";

export type GapMarket = {
  key: "anthropic" | "spacex";
  company: string;
  /** CoinGecko RWA id of the pre-IPO asset, and of the listed company. */
  rwaPre: string;
  rwaListed: string;
  /** CoinGecko coin ids: the pre-IPO token and a listed-share token with full price history. */
  cgPre: string;
  cgListed: string;
  preMint: string;
  preSymbol: string;
  /** The listed stock token on Solana (Backpack Securities), the conversion target. */
  listedMint: string;
  listedSymbol: string;
  phoenixSymbol: string;
  phoenixAssetId: number;
  tickScale: number;
  baseLotDecimals: number;
  /** Phoenix's top leverage tier. Liquidation starts at half of the margin it implies. */
  maxLeverage: number;
  /** Listed shares one UI pre-IPO token converts into. */
  ratio: number;
  /** Final unlock of the underlying shares (conversion at 1:1 before fees). */
  unlock: number;
  ipo: string;
  issuer: string;
  color: string;
};

export const MARKETS: GapMarket[] = [
  {
    key: "anthropic",
    company: "Anthropic",
    rwaPre: "anthropic-pre-ipo",
    rwaListed: "anthropic",
    cgPre: "anthropic-prestocks-2",
    cgListed: "anthropic-xstock",
    preMint: "Pren1FvFX6J3E4kXhJuCiAD5aDmGEb7qJRncwA8Lkhw",
    preSymbol: "ANTHROPIC",
    listedMint: "ANTBTZQ1EUuTxUs3tfeampxdqTWPHmwyJmcWj4xoAyNe",
    listedSymbol: "ANT",
    phoenixSymbol: "ANT",
    phoenixAssetId: 110,
    tickScale: 100,
    baseLotDecimals: 2,
    maxLeverage: 20,
    ratio: 1,
    unlock: 1811376000, // 2027-05-27
    ipo: "2026-11-20",
    issuer: "PreStocks",
    color: "#ff5b36",
  },
  {
    key: "spacex",
    company: "SpaceX",
    rwaPre: "spacex-pre-ipo",
    rwaListed: "spacex",
    cgPre: "spacex-prestocks-2",
    cgListed: "spacex-backpack-securities",
    preMint: "PreANxuXjsy2pvisWWMNB6YaJNzr7681wJJr2rHsfTh",
    preSymbol: "SPACEX",
    listedMint: "SPCXxcqXj6e5dJDVNovHN8744zkbhM2bYudU45BimGb",
    listedSymbol: "SPCX",
    phoenixSymbol: "SPCX",
    phoenixAssetId: 41,
    tickScale: 100,
    baseLotDecimals: 3,
    maxLeverage: 15,
    ratio: 1,
    unlock: 1801526400, // 2027-02-02
    ipo: "2026-06-11",
    issuer: "PreStocks",
    color: "#2f6fde",
  },
];

export const marketByKey = (k: string) => MARKETS.find((m) => m.key === k) ?? MARKETS[0];
