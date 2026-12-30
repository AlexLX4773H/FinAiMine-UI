import { ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useCountry, useCountryPath } from '../../app/country/CountryContext';
import { Missing } from '../../components/Missing';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { NewsItem as Article, SentimentLabel } from '../../data/contract';
import { newsClock, newsTime } from '../../lib/format';
import { useMoney } from '../../lib/money';
import styles from './NewsItem.module.css';

const LABELS: Record<SentimentLabel, { word: string; glyph: string }> = {
  bullish: { word: 'Bullish', glyph: '\u25B2' },
  bearish: { word: 'Bearish', glyph: '\u25BC' },
  neutral: { word: 'Neutral', glyph: '' },
};

/** Only a web address is made a link: the address comes from a feed, and `javascript:` and `data:` are addresses too. */
export function isWebAddress(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

interface NewsListItemProps {
  item: Article;
  /**
   * `page`: under a day's heading, so the time is the clock alone, and the stocks and the score are shown.
   * `dock`: narrow and about one stock, so the time carries its date and there are no chips or score.
   */
  variant: 'page' | 'dock';
}

/** One article, as a list item. The headline and the snippet are always text: they can hold a literal "<", and nothing here reads them as markup. */
export function NewsListItem({ item, variant }: NewsListItemProps) {
  const country = useCountry();
  const countryPath = useCountryPath();
  const money = useMoney();
  const label = item.sentiment_label === null ? null : LABELS[item.sentiment_label];
  const page = variant === 'page';
  return (
    <li className={styles.item} data-article="" data-variant={variant} tabIndex={-1}>
      <p className={styles.meta}>
        <time dateTime={item.published_at_ist}>
          {page
            ? newsClock(item.published_at_ist, country.timeZone)
            : newsTime(item.published_at_ist, country.timeZone, country.timeLabel)}
        </time>
        <span className={styles.source}>{item.source}</span>
        {label && (
          <span className={styles.label} data-label={item.sentiment_label}>
            {label.glyph && <span aria-hidden="true">{label.glyph}</span>}
            {label.word}
          </span>
        )}
      </p>
      <p className={styles.headline}>
        {isWebAddress(item.url) ? (
          <a className={styles.link} href={item.url} target="_blank" rel="noopener noreferrer">
            {item.headline}
            <ArrowUpRight className={styles.out} size={14} strokeWidth={1.5} aria-hidden />
            {' '}
            <VisuallyHidden>(opens in a new tab)</VisuallyHidden>
          </a>
        ) : (
          item.headline
        )}
      </p>
      {item.snippet !== '' && <p className={styles.snippet}>{item.snippet}</p>}
      {page && (
        <div className={styles.foot}>
          {item.symbols.length > 0 && (
            <ul className={styles.chips} aria-label="Stocks mentioned">
              {item.symbols.map((symbol) => (
                <li key={symbol}>
                  <Link className={styles.chip} to={countryPath(`/stocks/${encodeURIComponent(symbol)}`)}>
                    {symbol}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className={styles.score}>
            <span className={styles.scoreLabel}>score</span>{' '}
            {item.sentiment_compound === null ? (
              <Missing reason="This article has not been scored" focusable={false} />
            ) : (
              money.signedNum(item.sentiment_compound, 2)
            )}
          </p>
        </div>
      )}
    </li>
  );
}
