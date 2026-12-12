import { Link } from 'react-router-dom';
import { EmptyState } from '../../components/EmptyState';
import { PanelError } from '../../components/PanelError';
import { Skeleton } from '../../components/Skeleton';
import type { NewsItem, SentimentLabel } from '../../data/contract';
import { useNewsInfinite } from '../../data/queries';
import { newsTime } from '../../lib/format';
import styles from './StockNewsTab.module.css';

/** How many of the latest headlines the tab lists. */
const LIMIT = 20;

const LABELS: Record<SentimentLabel, { word: string; glyph: string }> = {
  bullish: { word: 'Bullish', glyph: '\u25B2' },
  bearish: { word: 'Bearish', glyph: '\u25BC' },
  neutral: { word: 'Neutral', glyph: '' },
};

/** Only a web address is made a link: the address comes from a feed, and `javascript:` is one. */
function isWebAddress(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

function Item({ item }: { item: NewsItem }) {
  const label = item.sentiment_label === null ? null : LABELS[item.sentiment_label];
  return (
    <li className={styles.item}>
      <p className={styles.meta}>
        <time dateTime={item.published_at_ist}>{newsTime(item.published_at_ist)}</time>
        <span className={styles.source}>{item.source}</span>
        {label && (
          <span className={styles.label} data-label={item.sentiment_label}>
            {label.glyph && <span aria-hidden="true">{label.glyph}</span>}
            {label.word}
          </span>
        )}
      </p>
      {/* The headline and the snippet are always text. They can hold a literal "<", and nothing here reads them as markup. */}
      <p className={styles.headline}>
        {isWebAddress(item.url) ? (
          <a className={styles.link} href={item.url} target="_blank" rel="noopener noreferrer">
            {item.headline}
          </a>
        ) : (
          item.headline
        )}
      </p>
      {item.snippet !== '' && <p className={styles.snippet}>{item.snippet}</p>}
    </li>
  );
}

/** This stock's latest headlines, newest first, with the way to all of its news. */
export function StockNewsTab({ symbol }: { symbol: string }) {
  const query = useNewsInfinite({ symbols: [symbol], limit: LIMIT });
  const items = query.data?.pages[0]?.items ?? [];
  const all = (
    <Link className={styles.all} to={`/news?symbols=${encodeURIComponent(symbol)}`}>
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
            <Item key={item.id} item={item} />
          ))}
        </ul>
      )}
      {all}
    </div>
  );
}
