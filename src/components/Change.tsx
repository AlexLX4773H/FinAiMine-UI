import { direction, inrSigned, pct as formatPct, pts as formatPts, signed, type Direction } from '../lib/format';
import styles from './Change.module.css';
import { Missing } from './Missing';

interface ChangeProps {
  value: number | null | undefined;
  /** The value is a percentage: `+1.24%`. */
  pct?: boolean;
  /** The value is in percentage points: `+0.82 pts`. */
  pts?: boolean;
  /** The value is an amount of money: `+₹1,240.00`. */
  rupees?: boolean;
  /** Decimal places; the figure and its direction are judged at this precision. */
  dp?: number;
  /** Add a triangle, so the direction is not carried by colour alone. */
  glyph?: boolean;
  /** Why the value is missing, when that is known. */
  missingReason?: string;
}

const UP_GLYPH = '\u25B2';
const DOWN_GLYPH = '\u25BC';

function glyphFor(dir: Direction): string | null {
  switch (dir) {
    case 'up':
      return UP_GLYPH;
    case 'down':
      return DOWN_GLYPH;
    case 'flat':
    case 'none':
      return null;
    default: {
      const unreachable: never = dir;
      return unreachable;
    }
  }
}

function text(value: number, dp: number, pct: boolean, pts: boolean, rupees: boolean): string {
  if (rupees) return inrSigned(value, dp);
  if (pts) return formatPts(value, dp);
  if (pct) return formatPct(value, dp);
  return signed(value, dp);
}

/** A signed change, coloured by direction. Always carries its sign; the glyph is optional. */
export function Change({ value, pct = false, pts = false, rupees = false, dp = 2, glyph = false, missingReason }: ChangeProps) {
  const dir = direction(value, dp);
  if (value == null || dir === 'none') return <Missing reason={missingReason} />;
  const mark = glyph ? glyphFor(dir) : null;
  return (
    <span className={`${styles.change} ${styles[dir]}`} data-direction={dir}>
      {mark && (
        <span className={styles.glyph} aria-hidden="true">
          {mark}
        </span>
      )}
      {text(value, dp, pct, pts, rupees)}
    </span>
  );
}
