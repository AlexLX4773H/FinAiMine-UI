import { Skeleton } from '../components/Skeleton';
import { useOverview } from '../data/queries';
import { Breadth } from '../features/markets/Breadth';
import { ModelPanel } from '../features/markets/ModelPanel';
import { Movers } from '../features/markets/Movers';
import { NiftyMap } from '../features/markets/NiftyMap';
import { NiftyPanel } from '../features/markets/NiftyPanel';
import { SentimentPanel } from '../features/markets/SentimentPanel';
import { sessionDate } from '../lib/format';
import styles from './Markets.module.css';

/** The landing page: what the market did at the last close, panel by panel. Each panel loads and fails on its own. */
export default function Markets() {
  const { data, isError } = useOverview();
  const asOf = data?.as_of ?? null;
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Markets</h1>
        {data && !isError && asOf && <p className={styles.asOf}>{`Close of ${sessionDate(asOf)}`}</p>}
        {!data && !isError && <Skeleton width={152} height={16} />}
      </header>
      <div className={styles.grid}>
        <div className={styles.nifty}>
          <NiftyPanel />
        </div>
        <div className={styles.breadth}>
          <Breadth />
        </div>
        <div className={styles.wide}>
          <Movers />
        </div>
        <div className={styles.wide}>
          <NiftyMap />
        </div>
        <div className={styles.sentiment}>
          <SentimentPanel />
        </div>
        <div className={styles.model}>
          <ModelPanel />
        </div>
      </div>
    </div>
  );
}
