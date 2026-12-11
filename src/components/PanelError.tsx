import type { ReactNode } from 'react';
import { istClock } from '../lib/format';
import styles from './PanelError.module.css';

interface PanelErrorProps {
  /** What went wrong. Never shown: the copy is fixed, and a message can carry addresses or internals. */
  error: unknown;
  onRetry: () => void;
  /** When the cached data was last fetched (react-query's `dataUpdatedAt`); zero or absent means there is none. */
  dataUpdatedAt?: number;
  /** The cached data, shown under the notice when this session still holds some. */
  children?: ReactNode;
}

const UNREACHABLE = "Can't reach FinAiMine right now. Nothing is shown rather than old numbers.";

/** One panel's failure. The rest of the page keeps working, so this never takes over more than its own panel. */
export function PanelError({ error, onRetry, dataUpdatedAt, children }: PanelErrorProps) {
  const kind = error instanceof Error ? error.name : 'unknown';
  const hasCached = children != null && dataUpdatedAt != null && dataUpdatedAt > 0;
  if (hasCached) {
    return (
      <div className={styles.cached} data-error-kind={kind}>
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
    <div className={styles.error} role="alert" data-error-kind={kind}>
      <p className={styles.text}>{UNREACHABLE}</p>
      <button type="button" className={styles.retry} onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
