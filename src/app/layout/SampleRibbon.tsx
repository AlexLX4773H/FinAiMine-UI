import { env } from '../../env';
import styles from './SampleRibbon.module.css';

/** Under the top bar on every page while the app shows generated data. It cannot be dismissed. */
export function SampleRibbon() {
  if (env.dataMode !== 'sample') return null;
  return <div className={styles.ribbon}>SAMPLE DATA &mdash; not real prices</div>;
}
