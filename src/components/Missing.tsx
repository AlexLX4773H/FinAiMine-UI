import * as Tooltip from '@radix-ui/react-tooltip';
import { Tip } from '../app/layout/Tip';
import styles from './Missing.module.css';
import { useInTableCell } from './TableCellContext';

interface MissingProps {
  /** Why the figure is not there. Shown in a tooltip and read out; without one the dash is plain. */
  reason?: string;
  /**
   * Make the dash a tab stop, so the reason is reachable from the keyboard.
   * Inside a DataTable cell it never is: a column of missing figures would be a column of tab stops.
   * The reason is still read out and still shown on hover.
   */
  focusable?: boolean;
}

/** Same delay as the app's own provider (`app/providers.tsx`). */
const TOOLTIP_DELAY_MS = 300;

/** A figure that is not available: a dash, never zero. */
export function Missing({ reason, focusable = true }: MissingProps) {
  const inTable = useInTableCell();
  const dash = (
    <>
      <span aria-hidden="true">{'\u2014'}</span>
      <span className={styles.sr}>{reason ? `Not available: ${reason}` : 'Not available'}</span>
    </>
  );
  if (!reason) return <span className={styles.missing}>{dash}</span>;
  return (
    // Its own provider, so a dash shown outside the app's providers still renders instead of throwing.
    <Tooltip.Provider delayDuration={TOOLTIP_DELAY_MS}>
      <Tip label={reason} side="top">
        <span className={styles.missing} tabIndex={focusable && !inTable ? 0 : undefined}>
          {dash}
        </span>
      </Tip>
    </Tooltip.Provider>
  );
}
