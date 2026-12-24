import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import { useMe, useOverview } from '../data/queries';
import { canSeePredictions } from '../data/session';
import { Breadth } from '../features/markets/Breadth';
import { ModelPanel } from '../features/markets/ModelPanel';
import { Movers } from '../features/markets/Movers';
import { NiftyMap } from '../features/markets/NiftyMap';
import { NiftyPanel } from '../features/markets/NiftyPanel';
import { PageShowsReadErrors } from '../features/markets/Panel';
import { SentimentPanel } from '../features/markets/SentimentPanel';
import { sessionDate } from '../lib/format';
import styles from './Markets.module.css';

function Panels({ showModel }: { showModel: boolean }) {
  return (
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
      <div className={showModel ? styles.sentiment : styles.wide}>
        <SentimentPanel />
      </div>
      {showModel && (
        <div className={styles.model}>
          <ModelPanel />
        </div>
      )}
    </div>
  );
}

/**
 * The landing page: what the market did at the last close, panel by panel.
 * Every panel reads one overview, so when that read fails the page says so once: a single error with a retry, or,
 * when this session still holds the last good read, a single dated notice over panels that draw it. A panel that
 * cannot draw its own slice still fails on its own, without taking the others down.
 */
export default function Markets() {
  const showModel = canSeePredictions(useMe().data);
  const overview = useOverview();
  const { data, isError } = overview;
  const asOf = data?.as_of ?? null;
  const header = (
    <header className={styles.header}>
      <h1 className={styles.title}>Markets</h1>
      {data && asOf && <p className={styles.asOf}>{`Close of ${sessionDate(asOf)}`}</p>}
      {!data && !isError && <Skeleton width={152} height={16} />}
    </header>
  );
  if (isError && !data) {
    return (
      <div className={styles.page}>
        {header}
        <div className={styles.failure}>
          <PanelError error={overview.error} onRetry={() => void overview.refetch()} />
        </div>
      </div>
    );
  }
  return (
    <div className={styles.page}>
      {header}
      {isError ? (
        <PageShowsReadErrors.Provider value>
          <PanelError error={overview.error} onRetry={() => void overview.refetch()} dataUpdatedAt={overview.dataUpdatedAt}>
            <Panels showModel={showModel} />
          </PanelError>
        </PageShowsReadErrors.Provider>
      ) : (
        <Panels showModel={showModel} />
      )}
    </div>
  );
}
