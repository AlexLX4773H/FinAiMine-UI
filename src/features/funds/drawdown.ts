// A fund's worst fall (design 8.5): the biggest drop of its NAV from a high to a later low, in percent.

export interface NavSample {
  date: string;
  nav: number | null;
}

export interface Drawdown {
  /** Negative, in percent: `-12.4` is a fall of 12.4% from the peak. */
  pct: number;
  /** The date of the high the fall is measured from. */
  peakDate: string;
  /** The date of the low it reached. */
  troughDate: string;
}

/** A NAV that can stand for a unit's price: a missing one, or one that is not above zero, is not a price at all. */
const usable = (nav: number | null): nav is number => nav !== null && Number.isFinite(nav) && nav > 0;

/**
 * The largest fall from a running peak to a later low, over the points given (oldest first). A missing NAV is skipped:
 * it is not a fall to zero, and it does not end the peak that came before it.
 *
 * It is `null` when there is nothing to measure: fewer than two NAVs, or a series that never falls below an earlier high
 * (flat, or only rising). That is a series with no fall, not a fall of 0%.
 */
export function maxDrawdown(points: readonly NavSample[]): Drawdown | null {
  let peak: { nav: number; date: string } | null = null;
  let worst: Drawdown | null = null;
  let counted = 0;
  for (const { date, nav } of points) {
    if (!usable(nav)) continue;
    counted += 1;
    // A later high at the same level is the nearer one to the fall that follows it.
    if (peak === null || nav >= peak.nav) {
      peak = { nav, date };
      continue;
    }
    const pct = (nav / peak.nav - 1) * 100;
    if (worst === null || pct < worst.pct) worst = { pct, peakDate: peak.date, troughDate: date };
  }
  return counted < 2 ? null : worst;
}
