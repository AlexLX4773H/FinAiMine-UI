import { Children, type ReactNode } from 'react';
import { istClock } from '../lib/format';
import styles from './PanelError.module.css';

interface PanelErrorProps {
  /** What went wrong. Passed so a caller does not have to drop it, but never read or shown: the copy is fixed, and a message can carry addresses or internals. */
  error: unknown;
  onRetry: () => void;
  /** When the cached data was last fetched (react-query's `dataUpdatedAt`); zero or absent means there is none. */
  dataUpdatedAt?: number;
  /** The cached data, shown under the notice when this session still holds some. */
  children?: ReactNode;
}

const UNREACHABLE = "Can't reach FinAiMine right now. Nothing is shown rather than old numbers.";

/** True for something React would draw: not null, undefined, a boolean or an empty string. */
function hasContent(node: ReactNode): boolean {
  return Children.toArray(node).some((child) => child !== '');
}

/** One panel's failure. The rest of the page keeps working, so this never takes over more than its own panel. */
export function PanelError({ onRetry, dataUpdatedAt, children }: PanelErrorProps) {
  const hasCached = hasContent(children) && dataUpdatedAt != null && dataUpdatedAt > 0;
  if (hasCached) {
    return (
      <div className={styles.cached}>
        <div className={styles.notice} role="status">
          <span className={styles.text}>As of your last successful load, {istClock(dataUpdatedAt)}</span>
          <button type="button" className={styles.retry} onClick={onRetry}>
            Try again
          </button>
        </div>
        {children}
      </div>
    );
  }
  return (
    <div className={styles.error} role="alert">
      <p className={styles.text}>{UNREACHABLE}</p>
      <button type="button" className={styles.retry} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
