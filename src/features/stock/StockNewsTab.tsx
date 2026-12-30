import { Link } from 'react-router-dom';
import { useCountryPath } from '../../app/country/CountryContext';
import { EmptyState } from '../../components/EmptyState';
import { PanelError } from '../../components/PanelError';
import { Skeleton } from '../../components/Skeleton';
import { useNewsInfinite } from '../../data/queries';
import { NewsListItem } from '../news/NewsItem';
import styles from './StockNewsTab.module.css';

/** How many of the latest headlines the tab lists. */
const LIMIT = 20;

/** This stock's latest headlines, newest first, with the way to all of its news. */
export function StockNewsTab({ symbol }: { symbol: string }) {
  const countryPath = useCountryPath();
  const query = useNewsInfinite({ symbols: [symbol], limit: LIMIT });
  const items = query.data?.pages[0]?.items ?? [];
  const all = (
    <Link className={styles.all} to={countryPath(`/news?symbols=${encodeURIComponent(symbol)}`)}>
      All news for {symbol} {'\u2192'}
    </Link>
  );

  if (query.isError) {
    return (
      <div className={styles.tab}>
        <PanelError error={query.error} onRetry={() => void query.refetch()} dataUpdatedAt={query.dataUpdatedAt} />
      </div>
    );
  }
  if (query.isPending) {
    return (
      <div className={styles.tab} aria-hidden="true">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className={styles.skeleton}>
            <Skeleton width="40%" height={12} />
            <Skeleton height={20} />
            <Skeleton width="80%" height={12} />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className={styles.tab}>
      {items.length === 0 ? (
        <EmptyState title={`No headlines for ${symbol}`}>Headlines appear here once articles that mention {symbol} have been collected.</EmptyState>
      ) : (
        <ul className={styles.list} aria-label={`Latest news for ${symbol}`}>
          {items.map((item) => (
            <NewsListItem key={item.id} item={item} variant="dock" />
          ))}
        </ul>
      )}
      {all}
    </div>
  );
}
