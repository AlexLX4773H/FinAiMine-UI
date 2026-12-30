import styles from './DataNotice.module.css';

export const DATA_NOTICE_TEXT =
  'For research and education only. Not financial advice. Data may be delayed or wrong. FinAiMine is not affiliated with Yahoo, the SEC, Nasdaq, NYSE or S&P Dow Jones Indices.';

/** Required notice shown at the foot of every US page. */
export function DataNotice() {
  return (
    <footer className={styles.notice} aria-label="Data notice">
      {DATA_NOTICE_TEXT}
    </footer>
  );
}
