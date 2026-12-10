// The landing page's story: one illustrative path from today to unlock day, and what $1,000 does on it.
// Starts from live CoinGecko prices. The path itself is a scenario, not a forecast, and the page says so.

export type Day = { t: number; ts: number; listed: number; pre: number; gap: number; alone: number; locked: number };

const FEE = 0.01; // issuer transfer fee, each way
const PERP_FEES = 0.0007; // Phoenix taker fee, in and out

// Shape of the share price, as a multiple of today's: a rally, a hard drop around February, then recovery.
const WAY: [number, number][] = [
  [0, 1],
  [0.12, 1.05],
  [0.3, 0.9],
  [0.46, 0.71],
  [0.62, 0.79],
  [0.82, 0.97],
  [1, 1.06],
];

function shape(t: number) {
  for (let i = 1; i < WAY.length; i++) {
    const [t1, v1] = WAY[i];
    const [t0, v0] = WAY[i - 1];
    if (t <= t1) {
      const u = (t - t0) / (t1 - t0);
      const s = u * u * (3 - 2 * u);
      return v0 + (v1 - v0) * s;
    }
  }
  return WAY[WAY.length - 1][1];
}

export function buildStory(o: { listed: number; pre: number; now: number; unlock: number }): Day[] {
  const days = Math.max(2, Math.round((o.unlock - o.now) / 86_400));
  const g0 = 1 - o.pre / o.listed;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647 - 0.5);
  let noise = 0, gapNoise = 0;
  // $1,000 buys this many tokens, after the 1% fee on the way in; the lock also shorts that many shares
  const tokens = (1000 / o.pre) * (1 - FEE);
  const out: Day[] = [];
  for (let d = 0; d <= days; d++) {
    const t = d / days;
    if (d) {
      noise = noise * 0.9 + rnd() * 0.022;
      gapNoise = gapNoise * 0.85 + rnd() * 0.012;
    }
    const listed = o.listed * (shape(t) + (d && d < days ? noise : 0));
    // the gap closes as unlock nears, with day-to-day wobble, and is zero on the day
    const gap = d === days ? 0 : Math.max(0, g0 * Math.pow(1 - t, 0.75) + gapNoise * (1 - t));
    const pre = listed * (1 - gap);
    const end = d === days;
    const tokenValue = tokens * (end ? listed * (1 - FEE) : pre);
    const alone = tokenValue;
    const locked = tokenValue + tokens * (o.listed - listed) - 1000 * PERP_FEES;
    out.push({ t, ts: o.now + d * 86_400, listed, pre, gap, alone, locked });
  }
  return out;
}

/** The day at fraction t (0..1), interpolated. */
export function dayAt(story: Day[], t: number): Day {
  const x = Math.min(1, Math.max(0, t)) * (story.length - 1);
  const i = Math.floor(x), f = x - i;
  const a = story[i], b = story[Math.min(story.length - 1, i + 1)];
  const l = (k: keyof Day) => (a[k] as number) + ((b[k] as number) - (a[k] as number)) * f;
  return { t, ts: l("ts"), listed: l("listed"), pre: l("pre"), gap: l("gap"), alone: l("alone"), locked: l("locked") };
}
