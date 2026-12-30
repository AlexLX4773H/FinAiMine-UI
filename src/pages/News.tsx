import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import { useCountry, useCountryPath } from '../app/country/CountryContext';
import { useBand } from '../app/layout/bands';
import { EmptyState } from '../components/EmptyState';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import { StarGlyph } from '../components/StarGlyph';
import type { NewsItem } from '../data/contract';
import { useNewsInfinite, useStocks } from '../data/queries';
import { NewsFilters } from '../features/news/NewsFilters';
import { NewsListItem } from '../features/news/NewsItem';
import { NewsSummary } from '../features/news/NewsSummary';
import { groupByIstDay, hasFilters, toApiQuery, type DayGroup, type NewsView } from '../features/news/query';
import { useNewsView } from '../features/news/useNewsView';
import { useWatchlist } from '../features/watchlist/useWatchlist';
import { istToday, longDate, newsTime } from '../lib/format';
import styles from './News.module.css';

const NO_DATE = 'Date not available';
const SKELETON_ROWS = [0, 1, 2, 3, 4];

function Feed({ groups, listRef }: { groups: DayGroup[]; listRef: RefObject<HTMLDivElement> }) {
  return (
    <div ref={listRef}>
      {groups.map((group) => (
        <DayList key={group.day ?? 'undated'} group={group} />
      ))}
    </div>
  );
}

function DayList({ group }: { group: DayGroup }) {
  const headingId = useId();
  return (
    <section className={styles.day} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.dayTitle}>
        {group.day === null ? NO_DATE : longDate(group.day)}
      </h2>
      <ul className={styles.list}>
        {group.items.map((item) => (
          <NewsListItem key={item.id} item={item} variant="page" />
        ))}
      </ul>
    </section>
  );
}

function FeedSkeleton() {
  return (
    <div className={styles.skeleton} aria-hidden="true">
      <Skeleton width={160} height={16} />
      {SKELETON_ROWS.map((row) => (
        <div key={row} className={styles.skeletonRow}>
          <Skeleton width="30%" height={12} />
          <Skeleton height={20} />
          <Skeleton width="85%" height={12} />
        </div>
      ))}
    </div>
  );
}

interface EmptyProps {
  view: NewsView;
  onWiden: () => void;
  onClear: () => void;
}

/** Nothing matches: say so for the range chosen, and offer the two ways out. */
function NoMatch({ view, onWiden, onClear }: EmptyProps) {
  const filtered = hasFilters(view);
  const range = `the last ${view.days} days`;
  return (
    <EmptyState
      action={
        <div className={styles.actions}>
          {view.days === 7 && (
            <button type="button" className={styles.action} onClick={onWiden}>
              Widen to 30 days
            </button>
          )}
          {filtered && (
            <button type="button" className={styles.action} onClick={onClear}>
              Clear filters
            </button>
          )}
        </div>
      }
    >
      {filtered ? `No articles match these filters in ${range}.` : `No articles in ${range}.`}
    </EmptyState>
  );
}

interface WatchGuidanceProps {
  funds: boolean;
  failed: boolean;
  onShowAll: () => void;
}

/** "Only my watchlist" with no stock to ask about: the API would read an empty list as every stock, so nothing is asked. */
function WatchGuidance({ funds, failed, onShowAll }: WatchGuidanceProps) {
  const country = useCountry();
  const countryPath = useCountryPath();
  const message = failed ? (
    "Your watchlist couldn't be read just now, so its news can't be shown."
  ) : funds ? (
    <>
      Your watchlist holds only funds, and news is about stocks. Star <StarGlyph /> a stock to see its news here.
    </>
  ) : (
    <>
      Your watchlist is empty. Star <StarGlyph /> {country.hasFunds ? 'any stock or fund' : 'any stock'} to keep it here.
    </>
  );
  return (
    <div className={styles.panel}>
      <EmptyState
        action={
          <div className={styles.actions}>
            {!failed && (
              <Link className={styles.action} to={countryPath('/stocks')}>
                Browse stocks
              </Link>
            )}
            <button type="button" className={styles.action} onClick={onShowAll}>
              Show all news
            </button>
          </div>
        }
      >
        {message}
      </EmptyState>
    </div>
  );
}

/** What is said after "Load more": "1 more article loaded. 3 shown." */
const loadedMessage = (added: number, shown: number) => `${added} more ${added === 1 ? 'article' : 'articles'} loaded. ${shown} shown.`;

/** News about the Nifty 50, newest first and grouped by IST day. What is shown is in the address, so it can be linked to and shared. */
export default function News() {
  const country = useCountry();
  const { view, change } = useNewsView();
  const watchlist = useWatchlist();
  const stocks = useStocks();
  const phone = useBand() === 'mobile';

  const watchSymbols = useMemo(() => watchlist.items.filter((i) => i.kind === 'stock').map((i) => i.id), [watchlist.items]);
  const watchLoading = view.mine && watchlist.status === 'loading';
  const watchNone = view.mine && !watchLoading && watchSymbols.length === 0;
  // Asked only when it is known what to ask. An empty list is not sent: the API reads it as no filter, which is every stock.
  const blocked = watchLoading || watchNone;

  const today = istToday(new Date(), country.timeZone);
  const apiQuery = useMemo(() => toApiQuery(view, today, watchSymbols), [view, today, watchSymbols]);
  const query = useNewsInfinite(apiQuery, { enabled: !blocked });
  // Not asked, so not shown: while blocked the address of the query can be one the unfiltered read already cached.
  const data = blocked ? undefined : query.data;

  const items = useMemo(() => {
    const seen = new Map<string, NewsItem>();
    for (const page of data?.pages ?? []) for (const item of page.items) if (!seen.has(item.id)) seen.set(item.id, item);
    return [...seen.values()];
  }, [data]);
  const groups = useMemo(() => groupByIstDay(items, country.timeZone), [items, country.timeZone]);
  const summary = data?.pages[0]?.summary;
  const tracked = useMemo(() => stocks.data?.stocks.map((s) => s.symbol) ?? [], [stocks.data]);

  // After "Load more", focus goes to the first new article (the button may be gone: there can be no more pages) and the
  // change is said politely.
  const listRef = useRef<HTMLDivElement>(null);
  const shownBefore = useRef<number | null>(null);
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    shownBefore.current = null;
    setAnnouncement('');
  }, [apiQuery]);
  useEffect(() => {
    const before = shownBefore.current;
    if (before === null || items.length <= before) return;
    shownBefore.current = null;
    listRef.current?.querySelectorAll<HTMLElement>('[data-article]')[before]?.focus();
    setAnnouncement(loadedMessage(items.length - before, items.length));
  }, [items.length]);

  // A failed page loads nothing, so "Load more" is not pending any more; focus goes to the way to try again.
  const footerRef = useRef<HTMLDivElement>(null);
  const nextPageFailed = query.isError && query.isFetchNextPageError;
  useEffect(() => {
    if (!nextPageFailed) return;
    shownBefore.current = null;
    footerRef.current?.querySelector('button')?.focus();
  }, [nextPageFailed]);

  const loadMore = () => {
    if (query.isFetchingNextPage) return;
    shownBefore.current = items.length;
    void query.fetchNextPage();
  };
  const retry = () => void query.refetch();
  const showAll = () => change({ mine: false });
  const clear = () => change({ symbols: [], sentiment: undefined, source: undefined, mine: false });

  const newest = items[0] ? newsTime(items[0].published_at_ist, country.timeZone, country.timeLabel) : null;

  const footer = nextPageFailed ? (
    <div ref={footerRef}>
      <PanelError error={query.error} onRetry={loadMore} />
    </div>
  ) : query.hasNextPage ? (
    <button type="button" className={styles.more} aria-disabled={query.isFetchingNextPage || undefined} onClick={loadMore}>
      {query.isFetchingNextPage ? 'Loading\u2026' : 'Load more'}
    </button>
  ) : (
    <p className={styles.end}>That's every article for these filters.</p>
  );

  let feed;
  if (blocked) {
    feed = watchLoading ? (
      <FeedSkeleton />
    ) : (
      <WatchGuidance funds={watchlist.items.length > 0} failed={watchlist.status === 'error' && watchlist.items.length === 0} onShowAll={showAll} />
    );
  } else if (query.isError && !data) {
    feed = <PanelError error={query.error} onRetry={retry} />;
  } else if (!data) {
    feed = <FeedSkeleton />;
  } else if (items.length === 0) {
    feed = <NoMatch view={view} onWiden={() => change({ days: 30 })} onClear={clear} />;
  } else {
    const list = (
      <>
        <Feed groups={groups} listRef={listRef} />
        {footer}
      </>
    );
    feed =
      query.isError && !nextPageFailed ? (
        <PanelError error={query.error} onRetry={retry} dataUpdatedAt={query.dataUpdatedAt}>
          {list}
        </PanelError>
      ) : (
        list
      );
  }

  const showSummary = !blocked && (!query.isError || data !== undefined);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>News</h1>
        <p className={styles.asOf}>
          {newest ? (
            `Times in ${country.timeLabel} \u00B7 newest ${newest}`
          ) : query.isPending ? (
            // The line is as long once it has loaded, so its arrival does not move the heading beside it.
            <span className={styles.asOfLoading}>
              {`Times in ${country.timeLabel}`} {'\u00B7'} newest <Skeleton width={128} height={16} />
            </span>
          ) : (
            `Times in ${country.timeLabel}`
          )}
        </p>
      </header>
      <NewsFilters view={view} change={change} sources={summary?.sources ?? []} tracked={tracked} />
      <div className={styles.layout}>
        <section className={showSummary ? styles.feed : `${styles.feed} ${styles.alone}`} aria-label="News feed" aria-busy={query.isFetching && !query.isFetchingNextPage ? true : undefined}>
          {feed}
          <p className={styles.sr} role="status" aria-label="Feed updates">
            {announcement}
          </p>
        </section>
        {showSummary && <NewsSummary className={styles.summary} summary={summary} compact={phone} />}
      </div>
    </div>
  );
}
