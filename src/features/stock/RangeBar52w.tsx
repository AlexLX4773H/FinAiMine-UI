import { useMoney } from '../../lib/money';
import styles from './RangeBar52w.module.css';

interface RangeBar52wProps {
  low: number;
  high: number;
  close: number;
  /** 0..1, where the close sits between the two, as the API sends it. Worked out from the three when absent. */
  pos: number | null;
}

/** Where `close` sits from `low` (0) to `high` (1); never outside the track. */
function place(low: number, high: number, close: number, pos: number | null): number {
  const raw = pos ?? (high > low ? (close - low) / (high - low) : 0.5);
  return Math.min(1, Math.max(0, raw));
}

/**
 * A thin track from the 52-week low to the high with a gold dot at the close. The ends' values show on hover and on
 * keyboard focus, and the same figures are the bar's accessible name, so nothing depends on seeing it.
 */
export function RangeBar52w({ low, high, close, pos }: RangeBar52wProps) {
  const money = useMoney();
  const at = place(low, high, close, pos);
  const label = `52-week range: low ${money.price(low)}, high ${money.price(high)}, close ${money.price(close)}, ${money.num(at * 100, 0)}% of the way up`;
  return (
    <span className={styles.bar} role="group" aria-label={label} tabIndex={0}>
      <span className={styles.track} aria-hidden="true">
        <span className={styles.dot} style={{ left: `${at * 100}%` }} />
      </span>
      <span className={styles.ends} aria-hidden="true">
        <span>{money.price(low)}</span>
        <span>{money.price(high)}</span>
      </span>
    </span>
  );
}
