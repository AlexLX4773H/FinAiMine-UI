import { Change } from '../../components/Change';
import type { Column } from '../../components/DataTable';
import { Missing } from '../../components/Missing';
import { Sparkline } from '../../components/Sparkline';
import { Star } from '../../components/Star';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { FundRow } from '../../data/contract';
import { navFmt, shortDate } from '../../lib/format';
import { sparkChange } from '../screener/columns';
import { NEEDS_3Y } from './copy';
import { schemeName } from './schemeName';
import styles from './columns.module.css';

// The same size as the screener's (the page leaves the column out where there is no room for it), so a fund's line reads like a stock's.
const SPARK_WIDTH = 96;
const SPARK_HEIGHT = 28;

const NO_NAV = 'No NAV in the warehouse yet';
const NO_NAV_DATE = 'No NAV date in the warehouse yet';
const NO_PREVIOUS = 'No previous NAV to compare with';

function percent(id: string, header: string, read: (r: FundRow) => number | null, missingReason: string): Column<FundRow> {
  return {
    id,
    header,
    align: 'right',
    cell: (r) => <Change value={read(r)} pct glyph missingReason={missingReason} />,
    sortValue: read,
  };
}

/** The star, always first, never a choice. No width: a capped cell would clip the focus ring. */
const STAR: Column<FundRow> = {
  id: 'watchlist',
  header: <VisuallyHidden>Watchlist</VisuallyHidden>,
  cell: (r) => <Star kind="fund" id={r.code} />,
};

/**
 * The funds table: the scheme (kept at the left edge while the rest scrolls, cut to one line with its whole name as the
 * title), its code, the latest NAV with its own date, four returns, the 3-year annualised yield and 30 sessions.
 * The explanations sit in the headers beside the sort arrows, never inside a row (a row opens the fund).
 */
const COLUMNS: ReadonlyArray<Column<FundRow>> = [
  STAR,
  {
    id: 'name',
    header: 'Scheme',
    cell: (r) => schemeName(r.name),
    sortValue: (r) => r.name,
    sortLabel: 'scheme',
    sticky: true,
    // Wide enough to tell schemes apart, narrow enough that the figures fit beside the sidebar and the dock.
    width: '224px',
    truncate: true,
    // The plan and the option (Direct or Regular, Growth or IDCW) come last and are what tells one scheme from another.
    lines: 2,
    title: (r) => r.name,
  },
  {
    id: 'code',
    header: 'Code',
    cell: (r) => r.code,
    sortValue: (r) => r.code,
  },
  {
    id: 'nav',
    header: 'NAV',
    term: 'nav',
    align: 'right',
    cell: (r) => (r.nav === null ? <Missing reason={NO_NAV} /> : navFmt(r.nav)),
    sortValue: (r) => r.nav,
  },
  {
    // Each fund has its own: it can differ from the stock close date, and from the next fund's.
    id: 'nav_date',
    header: 'NAV date',
    align: 'right',
    cell: (r) => (r.nav_date === null ? <Missing reason={NO_NAV_DATE} /> : shortDate(r.nav_date)),
    sortValue: (r) => r.nav_date,
  },
  percent('ret_1d_pct', '1D', (r) => r.ret_1d_pct, NO_PREVIOUS),
  percent('ret_1m_pct', '1M', (r) => r.ret_1m_pct, 'Needs 1 month of NAV history'),
  percent('ret_6m_pct', '6M', (r) => r.ret_6m_pct, 'Needs 6 months of NAV history'),
  percent('ret_1y_pct', '1Y', (r) => r.ret_1y_pct, 'Needs 1 year of NAV history'),
  {
    id: 'cagr_3y_pct',
    header: '3Y a.y.',
    term: 'annualised_yield',
    align: 'right',
    cell: (r) => <Change value={r.cagr_3y_pct} pct glyph missingReason={NEEDS_3Y} />,
    sortValue: (r) => r.cagr_3y_pct,
  },
  {
    id: 'spark_30',
    header: '30 sessions',
    cell: (r) => (
      <span className={styles.spark}>
        <Sparkline values={r.spark_30} width={SPARK_WIDTH} height={SPARK_HEIGHT} />
      </span>
    ),
    sortValue: (r) => sparkChange(r.spark_30),
    // Holds the visible "30 sessions", so the name contains the words on the button (WCAG 2.5.3).
    sortLabel: '30 sessions change',
  },
];

/** On a phone the scheme is narrower, and the code (which the fund's own page shows) is left out, so the NAV is on the first screen. */
const PHONE_SCHEME_WIDTH = '148px';
const PHONE_COLUMNS: ReadonlyArray<Column<FundRow>> = COLUMNS.filter((c) => c.id !== 'code').map((c) =>
  c.id === 'name' ? { ...c, width: PHONE_SCHEME_WIDTH } : c,
);

export const fundColumns = (phone: boolean): ReadonlyArray<Column<FundRow>> => (phone ? PHONE_COLUMNS : COLUMNS);
