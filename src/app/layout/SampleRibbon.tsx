import { env } from '../../env';
import styles from './SampleRibbon.module.css';

/**
 * Under the top bar on every page while the app shows generated data. It cannot be dismissed.
 * A named region of its own, so the notice sits inside a landmark like the rest of the page (and can be found by one).
 */
export function SampleRibbon() {
  if (env.dataMode !== 'sample') return null;
  return (
    <section className={styles.ribbon} aria-label="Sample data notice">
      SAMPLE DATA &mdash; not real prices
    </section>
  );
}
