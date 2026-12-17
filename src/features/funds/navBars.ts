import type { NavPoint } from '../../data/contract';
import type { Bar } from '../chart/bars';

/**
 * A fund's NAV history as the chart's bars. A NAV is a close and nothing else: the open, high, low, volume and delivery
 * are missing, not zero. A date with no NAV keeps its place as a bar with no close, which the chart draws as a gap.
 */
export function navBars(points: readonly NavPoint[]): Bar[] {
  return points.map(({ date, nav }) => ({
    date,
    open: null,
    high: null,
    low: null,
    close: nav,
    volume: null,
    delivery_pct: null,
    delivery_spike: false,
    avg_sentiment: null,
    news_count: null,
  }));
}
