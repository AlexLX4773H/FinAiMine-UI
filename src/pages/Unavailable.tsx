import { env } from '../env';
import styles from './fullPage.module.css';

interface UnavailableProps {
  onRetry: () => void;
  /** A retry is under way: the button says so and ignores clicks. */
  busy?: boolean;
  /** Renders inside AppShell's main region instead of taking over the whole viewport. */
  embedded?: boolean;
}

function expectedHostAddress(): string | null {
  if (!env.dataUrl) return null;
  let dataHostname: string;
  try {
    dataHostname = new URL(env.dataUrl).hostname;
  } catch {
    return null;
  }
  const { protocol, hostname, port, pathname } = window.location;
  if (!dataHostname || !hostname || hostname.toLowerCase() === dataHostname.toLowerCase()) {
    return null;
  }
  return `${protocol}//${dataHostname}${port ? `:${port}` : ''}${pathname}`;
}

/**
 * Shown when Data can't be reached and sign-in hasn't been verified yet.
 * Embedded inside AppShell so the shell, status banner, and disabled navigation remain visible.
 * Copy is fixed and never displays raw error text.
 */
export default function Unavailable({ onRetry, busy = false, embedded = false }: UnavailableProps) {
  const rightHost = expectedHostAddress();
  const content = rightHost ? (
    <div className={styles.card}>
      <p className={styles.message}>
        Open FinAiMine at{' '}
        <a className={styles.link} href={rightHost}>
          {rightHost}
        </a>
        . Sign-in only works on that address.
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
  ) : (
    <div className={styles.card}>
      <p className={styles.message}>
        Can&apos;t reach FinAiMine Data right now. Market data and sign-in will return when the connection recovers.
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
  );

  if (embedded) {
    return <div className={styles.embedded}>{content}</div>;
  }
  return <main className={styles.page}>{content}</main>;
}
