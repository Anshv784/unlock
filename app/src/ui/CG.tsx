// "Data: CoinGecko" attribution, shown next to every number that comes from it.
export const CG_LOGO = "https://static.coingecko.com/s/thumbnail-007177f3eca19695592f0b8b0eabbdae282b54154e1be912285c9034ea6cbaf2.png";
export function CG({ what }: { what?: string }) {
  return (
    <span className="cg">
      <img src={CG_LOGO} alt="" />
      {what ? <>{what} · </> : null}
      <b>CoinGecko</b>
    </span>
  );
}
