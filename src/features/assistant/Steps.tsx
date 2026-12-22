import { memo } from 'react';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { formatSeconds, useElapsed } from './useElapsed';
import { buildRows, type RowState, type StepRowsInput } from './stepRows';
import styles from './Steps.module.css';

const MARK: Record<RowState, string> = { running: '●', done: '✓', failed: '✕' };
const STATE_WORD: Record<RowState, string> = { running: 'Running', done: 'Done', failed: 'Failed' };

/** The running time of the current row: text that changes once a second, and nothing else. */
function Elapsed({ since }: { since: number }) {
  const seconds = useElapsed(since);
  return <span className={styles.elapsed}> · {formatSeconds(seconds ?? 0)}</span>;
}

export type StepsProps = StepRowsInput;

/**
 * What the assistant is doing, row by row, in the order it happened: a `●` while it runs, `✓` when it is done, `✕` if it
 * failed. The row it is on carries its running time.
 */
export const Steps = memo(function Steps(props: StepsProps) {
  const rows = buildRows(props);

  return (
    <ol className={styles.list}>
      {rows.map((row) => (
        <li
          key={row.id}
          className={styles.row}
          data-step-id={row.id}
          data-step-state={row.state}
          data-phase={row.phase ?? undefined}
          title={row.title ?? undefined}
        >
          <span className={styles.mark} aria-hidden="true">
            {MARK[row.state]}
          </span>
          <span className={styles.text}>
            <VisuallyHidden>{STATE_WORD[row.state]}: </VisuallyHidden>
            <span>{row.label}</span>
            {row.detail && <span className={styles.detail}> · {row.detail}</span>}
            {row.since !== null && <Elapsed since={row.since} />}
          </span>
        </li>
      ))}
    </ol>
  );
});
