import type { StateKey } from '../../lib/prefs/schema';
import { usePrefsRecovery, useSaveFailures, type SaveFailure } from '../../lib/prefs/usePref';
import styles from './SaveNotice.module.css';

const CONFLICT = "Your change conflicted with another tab and wasn't kept.";

/** What a key holds, for a sentence about it: `plural` picks "were" or "was". Everything saved is the user's, so it says "Your". */
function subject(key: StateKey): { text: string; plural: boolean } {
  if (key === 'watchlist') return { text: 'Your watchlist', plural: false };
  if (key === 'layouts') return { text: 'Your chart layouts', plural: true };
  if (key === 'formulas') return { text: 'Your formulas', plural: true };
  if (key === 'prefs') return { text: 'Your settings', plural: true };
  const target = key.slice('drawings:'.length);
  const fund = target.startsWith('FUND-') ? `fund ${target.slice('FUND-'.length)}` : target;
  return { text: `Your drawings on ${fund}`, plural: true };
}

function sentence({ key, kind }: SaveFailure): string {
  const { text, plural } = subject(key);
  switch (kind) {
    case 'unavailable':
      return `${text} ${plural ? "weren't" : "wasn't"} saved.`;
    case 'too-large':
      return `${text} ${plural ? 'are' : 'is'} too large to save. Remove some to save again.`;
    case 'conflict':
      return CONFLICT;
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

/**
 * In the shell, over every page, while a change the user made has not been saved. It stays until the save lands or the
 * user dismisses it, because a toast would be gone before anyone could act on it. Saved state is quiet otherwise.
 */
export function SaveNotice() {
  const failures = useSaveFailures();
  const { retry, dismiss } = usePrefsRecovery();
  if (failures.length === 0) return null;

  const lines = [...new Set(failures.map(sentence))];
  const canRetry = failures.some((f) => f.kind === 'unavailable');
  const settled = failures.filter((f) => f.kind !== 'unavailable');

  return (
    <div className={styles.notice} role="alert">
      <div className={styles.text}>
        <p className={styles.heading}>Changes not saved.</p>
        {lines.map((line) => (
          <p key={line} className={styles.line}>
            {line}
          </p>
        ))}
      </div>
      <div className={styles.actions}>
        {canRetry && (
          <button type="button" className={styles.button} onClick={retry}>
            Try again
          </button>
        )}
        {settled.length > 0 && (
          <button type="button" className={styles.button} onClick={() => settled.forEach((f) => dismiss(f.key))}>
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
}
