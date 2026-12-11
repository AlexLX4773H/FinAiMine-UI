import styles from './Wordmark.module.css';

/** The gold diamond and FINAIMINE. Not a link by itself: the top bar links it to Markets, the sign-in page doesn't. */
export function Wordmark() {
  return (
    <span className={styles.wordmark}>
      <svg className={styles.diamond} viewBox="9 9 46 46" aria-hidden>
        <path d="M32 9 L55 32 L32 55 L9 32 Z" fill="currentColor" />
      </svg>
      FINAIMINE
    </span>
  );
}
