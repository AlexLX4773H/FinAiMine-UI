import { useMoney } from '../../lib/money';
import styles from './StackedBar.module.css';

export type Segment = 'up' | 'down' | 'neutral';

export interface BarSegment {
  key: string;
  tone: Segment;
  count: number;
}

interface StackedBarProps {
  segments: ReadonlyArray<BarSegment>;
  /** What the bar says to a screen reader, counts included. */
  label: string;
}

/** A segment gets its number inside only when it is at least this share of the bar; thinner ones leave it to the text beside the bar. */
const LABEL_MIN_SHARE = 0.08;

/** One bar split by counts, with a 2px gap of surface between segments. The counts sit inside the segments that have room. */
export function StackedBar({ segments, label }: StackedBarProps) {
  const money = useMoney();
  const total = segments.reduce((sum, s) => sum + s.count, 0);
  const drawn = segments.filter((s) => s.count > 0);
  return (
    <div className={styles.bar} role="img" aria-label={label}>
      {drawn.map((s) => (
        <span key={s.key} className={styles.segment} data-segment={s.key} data-tone={s.tone} style={{ flexGrow: s.count }}>
          {s.count / total >= LABEL_MIN_SHARE ? money.num(s.count) : null}
        </span>
      ))}
    </div>
  );
}

interface BarLegendProps {
  items: ReadonlyArray<{ key: string; tone: Segment; label: string }>;
}

/** What each colour of a bar stands for, in words. The bar's own counts and the text above it carry the numbers. */
export function BarLegend({ items }: BarLegendProps) {
  return (
    <ul className={styles.legend}>
      {items.map((item) => (
        <li key={item.key} className={styles.legendItem}>
          <span className={styles.key} data-tone={item.tone} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
