import { env } from '../env';
import styles from './fullPage.module.css';

interface UnavailableProps {
  onRetry: () => void;
  /** A retry is under way: the button says so and ignores clicks. */
  busy?: boolean;
}

function expectedHostAddress(): string | null {
  let apiHostname: string;
  try {
    apiHostname = new URL(env.apiUrl).hostname;
  } catch {
    return null;
  }
  const { protocol, hostname, port, pathname } = window.location;
  if (!apiHostname || !hostname || hostname.toLowerCase() === apiHostname.toLowerCase()) {
    return null;
  }
  return `${protocol}//${apiHostname}${port ? `:${port}` : ''}${pathname}`;
}

/** Shown in place of the whole app when FinAiMine can't be reached. The copy is fixed: it never shows the error's own text. */
export default function Unavailable({ onRetry, busy = false }: UnavailableProps) {
  const rightHost = expectedHostAddress();
  if (rightHost) {
    return (
      <main className={styles.page}>
        <div className={styles.card}>
          <p className={styles.message}>
            Open FinAiMine at{' '}
            <a className={styles.link} href={rightHost}>
              {rightHost}
            </a>
            . Sign-in only works on that address.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <p className={styles.message}>
          Can&apos;t reach FinAiMine right now. Nothing is shown rather than old numbers.
        </p>
        <button
          type="button"
          className={styles.button}
          aria-disabled={busy}
          onClick={() => {
            if (!busy) onRetry();
          }}
        >
          {busy ? 'Trying again\u2026' : 'Try again'}
        </button>
      </div>
    </main>
  );
}
