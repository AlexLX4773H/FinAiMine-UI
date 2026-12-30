import { Link } from 'react-router-dom';
import { useCountry, useCountryPath } from '../../app/country/CountryContext';
import { Tip } from '../../app/layout/Tip';
import { EmptyState } from '../../components/EmptyState';
import { Skeleton } from '../../components/Skeleton';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { DayCounts, MarketOverview, OverviewSentiment } from '../../data/contract';
import { num, shortDate, weekdayDate } from '../../lib/format';
import { useMoney, type NumberText } from '../../lib/money';
import { Explain } from '../glossary/Explain';
import { OverviewPanel } from './Panel';
import styles from './SentimentPanel.module.css';
import { BarLegend, StackedBar } from './StackedBar';

const NO_NEWS = 'No news scored in the last session';

const dayTotal = (d: DayCounts) => d.bullish + d.bearish + d.neutral;

export function counts(c: { bullish: number; bearish: number; neutral: number }, format: NumberText = num): string {
  return `${format(c.bullish)} bullish · ${format(c.bearish)} bearish · ${format(c.neutral)} neutral`;
}

/** One stacked column per day, bullish on top and bearish at the bottom, tall in proportion to the busiest day. */
export function Strip({ days, columns = 14 }: { days: readonly DayCounts[]; columns?: number }) {
  const money = useMoney();
  const busiest = Math.max(1, ...days.map(dayTotal));
  return (
    <div className={styles.stripBlock}>
      <div className={styles.strip} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} aria-hidden="true">
        {days.map((d) => (
          <Tip key={d.date} label={`${weekdayDate(d.date)}: ${counts(d, money.num)}`} side="top">
            <span className={styles.day} data-day={d.date}>
              <span className={styles.column} style={{ height: `${(dayTotal(d) / busiest) * 100}%` }}>
                {/* A part with no articles is left out, so it does not leave a gap behind. */}
                {d.bullish > 0 && <span className={styles.part} data-tone="up" style={{ flexGrow: d.bullish }} />}
                {d.neutral > 0 && <span className={styles.part} data-tone="neutral" style={{ flexGrow: d.neutral }} />}
                {d.bearish > 0 && <span className={styles.part} data-tone="down" style={{ flexGrow: d.bearish }} />}
              </span>
            </span>
          </Tip>
        ))}
      </div>
      <div className={styles.stripDates} aria-hidden="true">
        <span>{shortDate(days[0].date)}</span>
        <span>{shortDate(days[days.length - 1].date)}</span>
      </div>
      <VisuallyHidden as="div">
        <table>
          <caption>News sentiment by day</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Bullish</th>
              <th scope="col">Bearish</th>
              <th scope="col">Neutral</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <th scope="row">{weekdayDate(d.date)}</th>
                <td>{money.num(d.bullish)}</td>
                <td>{money.num(d.bearish)}</td>
                <td>{money.num(d.neutral)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </VisuallyHidden>
    </div>
  );
}

export function SentimentBody({ sentiment }: { sentiment: OverviewSentiment }) {
  const countryPath = useCountryPath();
  const money = useMoney();
  const { last_session: last, daily_14: days, most_covered: covered } = sentiment;
  return (
    <div className={styles.body}>
      <p className={styles.counts}>{counts(last, money.num)}</p>
      <StackedBar
        label={`Last session: ${money.num(last.bullish)} bullish, ${money.num(last.bearish)} bearish, ${money.num(last.neutral)} neutral`}
        segments={[
          { key: 'bullish', tone: 'up', count: last.bullish },
          { key: 'bearish', tone: 'down', count: last.bearish },
          { key: 'neutral', tone: 'neutral', count: last.neutral },
        ]}
      />
      <BarLegend
        items={[
          { key: 'bullish', tone: 'up', label: 'Bullish' },
          { key: 'bearish', tone: 'down', label: 'Bearish' },
          { key: 'neutral', tone: 'neutral', label: 'Neutral' },
        ]}
      />
      {days.length > 0 && <Strip days={days} />}
      {covered.length > 0 && (
        <div className={styles.covered}>
          <span className={styles.coveredLabel}>Most covered</span>
          <ul className={styles.coveredList} aria-label="Most covered">
            {covered.map((c) => (
              <li key={c.symbol}>
                <Link className={styles.coveredLink} to={countryPath(`/news?symbols=${encodeURIComponent(c.symbol)}`)}>
                  {c.symbol}
                </Link>
                {` (${money.num(c.count)})`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function SentimentSkeleton() {
  return (
    <div className={`${styles.body} ${styles.reserve}`} aria-hidden="true">
      <Skeleton width="75%" height={24} />
      <Skeleton height={28} />
      <Skeleton height={56} />
      <Skeleton width="60%" height={20} />
    </div>
  );
}

const selectSentiment = (o: MarketOverview) => o.sentiment;

/** What the last session's news sounded like, and the last 14 days of it. Scored by a program, so it can misread tone. */
export function SentimentPanel() {
  const country = useCountry();
  return (
    <OverviewPanel
      title={
        <>
          <Explain term="sentiment_score">News sentiment</Explain>
          {' \u00B7 last session'}
        </>
      }
      name="News sentiment"
      tileId="markets.sentiment"
      tileLabel="News sentiment"
      select={selectSentiment}
      isEmpty={(s) => s.last_session.bullish + s.last_session.bearish + s.last_session.neutral === 0}
      empty={<EmptyState title={NO_NEWS}>{`Counts appear once articles about the ${country.indexName} have been scored.`}</EmptyState>}
      skeleton={<SentimentSkeleton />}
    >
      {(sentiment) => <SentimentBody sentiment={sentiment} />}
    </OverviewPanel>
  );
}
