import { useId } from 'react';
import type { SourceRef } from '../../data/contract';
import { shortDate } from '../../lib/format';
import { ADVICE, NO_DATA_USED, SOURCES_LABEL, sourceTableLabel } from './copy';
import styles from './SourcesFooter.module.css';

/** Under every answer: the tables it read, each with its as-of date, or that it read none; and the advice line. */
export function SourcesFooter({ sources }: { sources: SourceRef[] }) {
  const labelId = useId();
  return (
    <footer className={styles.footer}>
      <div className={styles.sources}>
        {sources.length === 0 ? (
          <span>{NO_DATA_USED}</span>
        ) : (
          <>
            <span id={labelId}>{SOURCES_LABEL}</span>
            <ul className={styles.list} aria-labelledby={labelId}>
              {sources.map((ref) => {
                const name = sourceTableLabel(ref.table);
                return (
                  <li key={`${ref.table}|${ref.as_of ?? ''}`} className={styles.chip}>
                    {ref.as_of ? `${name} · ${shortDate(ref.as_of)}` : name}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      <p className={styles.advice}>{ADVICE}</p>
    </footer>
  );
}
