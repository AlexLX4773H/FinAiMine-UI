import { ChevronDown } from 'lucide-react';
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { useCountryPath } from '../../app/country/CountryContext';
import { Skeleton } from '../../components/Skeleton';
import type { NewsSummary as Summary } from '../../data/contract';
import { useMoney, type NumberText } from '../../lib/money';
import { Explain } from '../glossary/Explain';
import { counts, Strip } from '../markets/SentimentPanel';
import { BarLegend, StackedBar } from '../markets/StackedBar';
import styles from './NewsSummary.module.css';

/** The three labelled counts leave out articles the model has not scored. */
const notScored = (s: Summary) => Math.max(0, s.total - s.bullish - s.bearish - s.neutral);

const articlesText = (total: number, format: NumberText) => `${format(total)} ${total === 1 ? 'article' : 'articles'}`;

function Body({ summary, showTotal }: { summary: Summary; showTotal: boolean }) {
  const money = useMoney();
  const countryPath = useCountryPath();
  const labelled = summary.bullish + summary.bearish + summary.neutral;
  const unscored = notScored(summary);
  return (
    <div className={styles.body}>
      {showTotal && <p className={styles.total}>{articlesText(summary.total, money.num)}</p>}
      {labelled > 0 && (
        <>
          <p className={styles.counts}>{counts(summary, money.num)}</p>
          <StackedBar
            label={`${money.num(summary.bullish)} bullish, ${money.num(summary.bearish)} bearish, ${money.num(summary.neutral)} neutral`}
            segments={[
              { key: 'bullish', tone: 'up', count: summary.bullish },
              { key: 'bearish', tone: 'down', count: summary.bearish },
              { key: 'neutral', tone: 'neutral', count: summary.neutral },
            ]}
          />
          <BarLegend
            items={[
              { key: 'bullish', tone: 'up', label: 'Bullish' },
              { key: 'bearish', tone: 'down', label: 'Bearish' },
              { key: 'neutral', tone: 'neutral', label: 'Neutral' },
            ]}
          />
        </>
      )}
      {unscored > 0 && <p className={styles.note}>{`${money.num(unscored)} not scored`}</p>}
      {summary.daily_14.some((d) => d.bullish + d.bearish + d.neutral > 0) && (
        <div className={styles.strip}>
          <Strip days={summary.daily_14} />
          <p className={styles.note}>Last 14 days. The date range doesn't apply.</p>
        </div>
      )}
      {summary.most_covered.length > 0 && (
        <div className={styles.covered}>
          <span className={styles.coveredLabel}>Most covered</span>
          <ul className={styles.coveredList} aria-label="Most covered">
            {summary.most_covered.map((c) => (
              <li key={c.symbol}>
                <Link className={styles.coveredLink} to={countryPath(`/news?symbols=${encodeURIComponent(c.symbol)}`)}>
                  {c.symbol}
                </Link>{' '}
                <span>{`(${money.num(c.count)})`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className={styles.how}>
        <p className={styles.howTitle}>
          <Explain term="sentiment_score">How sentiment is scored</Explain>
        </p>
        <p className={styles.note}>Each article is scored automatically from its text, so a score can be wrong.</p>
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className={styles.body} aria-hidden="true">
      <Skeleton width="50%" height={32} />
      <Skeleton width="80%" height={24} />
      <Skeleton height={28} />
      <Skeleton height={56} />
      <Skeleton width="60%" height={20} />
    </div>
  );
}

/**
 * What the whole filtered set sounds like: the counts come from the API's summary, which covers every article that
 * matches, not only the pages loaded so far. (The 14-day strip is the one part that ignores the date range, and says so.)
 * On a phone it folds to one line, so the feed is what the first screen shows.
 */
export function NewsSummary({ summary, className, compact = false }: { summary: Summary | undefined; className?: string; compact?: boolean }) {
  const headingId = useId();
  const money = useMoney();
  const classes = `${styles.panel} ${className ?? ''}`;
  if (compact && !summary) {
    // Folded to one line once it has loaded, so that is the room it holds while it loads (the full block would push the feed up).
    return (
      <section className={classes} aria-labelledby={headingId}>
        <div className={styles.foldRow}>
          <h2 id={headingId} className={styles.title}>
            This selection
          </h2>
          <span className={styles.foldTotal}>
            <Skeleton width={96} height={16} />
          </span>
          <span className={styles.foldChevron} style={{ width: 16, height: 16 }} />
        </div>
      </section>
    );
  }
  if (compact && summary) {
    return (
      <section className={classes} aria-labelledby={headingId}>
        <details className={styles.fold}>
          <summary className={styles.foldRow}>
            <h2 id={headingId} className={styles.title}>
              This selection
            </h2>
            <span className={styles.foldTotal}>{articlesText(summary.total, money.num)}</span>
            <ChevronDown className={styles.foldChevron} size={16} strokeWidth={1.5} aria-hidden />
          </summary>
          <Body summary={summary} showTotal={false} />
        </details>
      </section>
    );
  }
  return (
    <section className={classes} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.title}>
        This selection
      </h2>
      {summary ? <Body summary={summary} showTotal /> : <Loading />}
    </section>
  );
}
