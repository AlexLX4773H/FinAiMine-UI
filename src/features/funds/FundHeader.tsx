import { Change } from '../../components/Change';
import { Missing } from '../../components/Missing';
import { Skeleton } from '../../components/Skeleton';
import { Star } from '../../components/Star';
import type { FundRow } from '../../data/contract';
import { navFmt, weekdayDate } from '../../lib/format';
import { Explain } from '../glossary/Explain';
import { schemeName } from './schemeName';
import styles from './FundHeader.module.css';

const NO_NAV = 'No NAV in the warehouse yet';
const NO_CHANGE = 'No previous NAV to compare with';

/**
 * The scheme's name and code, its latest NAV to 4 decimals with the day's change, and the date of that NAV (a fund's own
 * date: it is not the stock close date). The name can be seventy characters: it is cut to one line and the whole of it is
 * the heading's title and its text.
 */
export function FundHeader({ fund }: { fund: FundRow }) {
  return (
    <header className={styles.header}>
      <div className={styles.identity}>
        <Star kind="fund" id={fund.code} />
        <h1 className={styles.name} title={fund.name}>
          {schemeName(fund.name)}
        </h1>
      </div>
      <p className={styles.meta}>
        <span>Code {fund.code}</span>
        <span className={styles.session}>
          {fund.nav_date === null ? <Missing reason="No NAV date in the warehouse yet" /> : <>NAV of {weekdayDate(fund.nav_date)}</>}
        </span>
      </p>
      <div className={styles.figures}>
        <span className={styles.label}>
          <Explain term="nav">NAV</Explain>
        </span>
        <span className={styles.price}>{fund.nav === null ? <Missing reason={NO_NAV} /> : navFmt(fund.nav)}</span>
        <span className={styles.change}>
          <Change value={fund.ret_1d_pct} pct glyph missingReason={NO_CHANGE} />
          <span className={styles.period}>1 day</span>
        </span>
      </div>
    </header>
  );
}

/** The header while the fund loads: the same rows as the loaded one (the code is already known), so the chart under it does not move. */
export function FundHeaderSkeleton({ code }: { code: string }) {
  return (
    <header className={styles.header}>
      <div className={styles.identity}>
        <Star kind="fund" id={code} />
        <h1 className={`${styles.name} ${styles.nameLoading}`}>{code}</h1>
      </div>
      <p className={styles.meta}>
        <Skeleton width={200} height={16} />
      </p>
      <div className={styles.figures} aria-hidden="true">
        <span className={styles.label}>
          <Skeleton width={32} height={20} />
        </span>
        <span className={styles.price}>
          <Skeleton width={152} height={40} />
        </span>
        <span className={styles.change}>
          <Skeleton width={96} height={20} />
        </span>
      </div>
    </header>
  );
}
