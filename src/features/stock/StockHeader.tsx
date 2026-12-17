import { Change } from '../../components/Change';
import { Missing } from '../../components/Missing';
import { Skeleton } from '../../components/Skeleton';
import { Star } from '../../components/Star';
import type { StockDetail } from '../../data/contract';
import { inr, pts, weekdayDate } from '../../lib/format';
import { Explain } from '../glossary/Explain';
import { RangeBar52w } from './RangeBar52w';
import styles from './StockHeader.module.css';

const NO_CLOSE = 'No close in the warehouse for this session';
const NO_CHANGE = 'No previous close to compare with';
const NO_EXCESS = "The stock or the Nifty 50 has no close to compare over this session";
const NO_52W = "The history doesn't reach back 52 weeks yet";

/** The symbol and name, the latest close with its change, how it did against the Nifty 50, and where it sits in its 52-week range. */
export function StockHeader({ detail }: { detail: StockDetail }) {
  const { quote, symbol, name } = detail;
  const { close, week_52_low: low, week_52_high: high, pos_52w: pos } = quote;
  return (
    <header className={styles.header}>
      <div className={styles.identity}>
        <Star kind="stock" id={symbol} />
        <h1 className={styles.symbol}>{symbol}</h1>
        <span className={styles.name} title={name}>
          {name}
        </span>
        <span className={styles.session}>NSE {'\u00B7'} Close of {weekdayDate(quote.date)}</span>
      </div>
      <div className={styles.figures}>
        <span className={styles.price}>{close === null ? <Missing reason={NO_CLOSE} /> : inr(close)}</span>
        <span className={styles.change}>
          <Change value={quote.change} missingReason={NO_CHANGE} />
          <Change value={quote.change_pct} pct glyph missingReason={NO_CHANGE} />
        </span>
        <span className={styles.versus}>
          <Explain term="vs_nifty" value={quote.excess_1d_pts}>
            vs Nifty
          </Explain>{' '}
          <span className={styles.period}>1 day</span>{' '}
          {quote.excess_1d_pts === null ? <Missing reason={NO_EXCESS} /> : <span className={styles.excess}>{pts(quote.excess_1d_pts)}</span>}
        </span>
        <span className={styles.range}>
          <Explain term="range_52w" value={pos}>
            52W
          </Explain>
          {low !== null && high !== null && close !== null ? (
            <RangeBar52w low={low} high={high} close={close} pos={pos} />
          ) : (
            <Missing reason={NO_52W} />
          )}
        </span>
      </div>
    </header>
  );
}

/**
 * The header while the stock loads: the same rows as the loaded one (symbol and star are already known), with a block
 * for each figure, so the chart under it does not move when the figures arrive.
 */
export function StockHeaderSkeleton({ symbol }: { symbol: string }) {
  return (
    <header className={styles.header}>
      <div className={styles.identity}>
        <Star kind="stock" id={symbol} />
        <h1 className={styles.symbol}>{symbol}</h1>
        <span className={styles.name}>
          <Skeleton width={200} height={20} />
        </span>
        <span className={styles.session}>
          <Skeleton width={160} height={16} />
        </span>
      </div>
      <div className={styles.figures} aria-hidden="true">
        <span className={styles.price}>
          <Skeleton width={168} height={40} />
        </span>
        <span className={styles.change}>
          <Skeleton width={136} height={24} />
        </span>
        <span className={styles.versus}>
          <Skeleton width={152} height={20} />
        </span>
        <span className={styles.range}>
          <Skeleton width={160} height={16} />
        </span>
      </div>
    </header>
  );
}
