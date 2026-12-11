import { Tip } from '../app/layout/Tip';
import styles from './Missing.module.css';

interface MissingProps {
  /** Why the figure is not there. Shown in a tooltip and read out; without one the dash is plain. */
  reason?: string;
}

/** A figure that is not available: a dash, never zero. */
export function Missing({ reason }: MissingProps) {
  if (!reason) {
    return (
      <span className={styles.missing}>
        <span aria-hidden="true">{'\u2014'}</span>
        <span className={styles.sr}>Not available</span>
      </span>
    );
  }
  return (
    <Tip label={reason} side="top">
      {/* Focusable so the reason is reachable from the keyboard, not only by hovering. */}
      <span className={styles.missing} tabIndex={0}>
        <span aria-hidden="true">{'\u2014'}</span>
        <span className={styles.sr}>Not available: {reason}</span>
      </span>
    </Tip>
  );
}
