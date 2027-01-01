import { COUNTRIES, type Country } from '../../app/country/country';
import { CompanyLogo } from '../../components/CompanyLogo';
import { Change } from '../../components/Change';
import type { Column } from '../../components/DataTable';
import { Missing } from '../../components/Missing';
import { NIFTY_MIN_WIDTH, Sparkline } from '../../components/Sparkline';
import { SpikeMark } from '../../components/SpikeMark';
import { Star } from '../../components/Star';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { Spark, StockRow } from '../../data/contract';
import { moneyFor, type MoneyFormatters } from '../../lib/money';
import { SCREENER_COLUMN_IDS, isScreenerColumnId, type ScreenerColumnId } from './columnIds';
import styles from './columns.module.css';

// The 30-session line is drawn at the width the spec gives it, 96px, where the Nifty line also shows. Where the table has no room
// for that (beside the sidebar and the dock at 1440px) the page leaves the column out: it never draws a narrower line.
const SPARK_WIDTH = NIFTY_MIN_WIDTH;
const SPARK_HEIGHT = 28;

const NOT_THERE = 'Not in the warehouse for this session';
const NOT_YET = 'Not in the warehouse yet';
const NO_MODEL = 'No model estimate for this stock yet';
const NOT_BEATING = "Model doesn't beat its baseline";
const NO_NEWS = 'No scored news in the last 7 days';
const NO_F_SCORE = 'No Piotroski F-score available for this stock';
const NO_MAGIC_RANK = 'Not ranked by the Magic Formula';

/** What the column chooser calls each column. The star and the symbol are not a choice, so they are not here. */
export const CHOOSABLE_LABELS: Partial<Record<ScreenerColumnId, string>> = {
  name: 'Name',
  close: 'Close',
  ret_1d_pct: '1D',
  ret_1w_pct: '1W',
  ret_1m_pct: '1M',
  ret_1y_pct: '1Y',
  excess_1m_pts: 'vs Nifty 1M',
  rsi_14: 'RSI',
  delivery_pct: 'Delivery %',
  sentiment_7d: 'Sentiment 7D',
  model: 'Model estimate',
  pe: 'P/E',
  market_cap: 'Market cap',
  volatility_20d_pct: 'Volatility 20D',
  pos_52w: '52-week position',
  f_score: 'F-score',
  magic_rank: 'Magic rank',
  spark_30: '30 sessions',
};

export const CHOOSABLE_IDS: readonly ScreenerColumnId[] = SCREENER_COLUMN_IDS.filter((id) => id in CHOOSABLE_LABELS);

/** Label for a choosable column in the given country. */
export function choosableLabel(id: ScreenerColumnId, country: Country = COUNTRIES.in): string {
  if (id === 'excess_1m_pts') return `vs ${country.indexShort} 1M`;
  return CHOOSABLE_LABELS[id] ?? id;
}

/** Choosable column ids filtered for the signed-in user's prediction visibility and active country. */
export function choosableColumnIds(showModel: boolean, showDelivery = true): readonly ScreenerColumnId[] {
  return CHOOSABLE_IDS.filter((id) => (showModel || id !== 'model') && (showDelivery || id !== 'delivery_pct'));
}

/** The saved choice, cleaned: real columns only, in the table's order, and the symbol always (it is what a row is). */
export function visibleColumnIds(saved: readonly string[], showModel = true, showDelivery = true): ScreenerColumnId[] {
  const chosen = new Set(saved.filter(isScreenerColumnId));
  return SCREENER_COLUMN_IDS.filter(
    (id) => (id === 'symbol' || chosen.has(id)) && (showModel || id !== 'model') && (showDelivery || id !== 'delivery_pct'),
  );
}

/** On a phone these are always shown, whatever was chosen... */
export const PHONE_ALWAYS: readonly ScreenerColumnId[] = ['close', 'ret_1d_pct'];
/** ...and this one never is: there is no room for the name beside the symbol. */
export const PHONE_NEVER: readonly ScreenerColumnId[] = ['name'];

/** On a phone there is room for the symbol, the close and the day's move; the rest scrolls sideways. The name is left out. */
export function phoneColumnIds(ids: readonly ScreenerColumnId[]): ScreenerColumnId[] {
  const wanted = new Set<ScreenerColumnId>([...ids, ...PHONE_ALWAYS]);
  return SCREENER_COLUMN_IDS.filter((id) => wanted.has(id) && !PHONE_NEVER.includes(id));
}

/** How the line moved over its window, as a ratio, for sorting. Null when fewer than two sessions have a close. */
export function sparkChange(spark: Spark): number | null {
  const usable = spark.filter((v): v is number => v != null && Number.isFinite(v));
  if (usable.length < 2 || usable[0] <= 0) return null;
  return usable[usable.length - 1] / usable[0] - 1;
}

function changeSizeText(value: number | null, unit: '%' | ' pts', money: MoneyFormatters): string {
  if (value == null) return '';
  if (Math.abs(value) < 0.005) return `0.00${unit}`;
  const glyph = value < 0 ? '\u25BC' : '\u25B2';
  const sign = value < 0 ? '\u2212' : '+';
  return `${glyph} ${sign}${money.num(Math.abs(value), 2)}${unit}`;
}

function percent(
  id: ScreenerColumnId,
  header: string,
  read: (r: StockRow) => number | null,
  money: MoneyFormatters,
  term?: Column<StockRow>['term'],
): Column<StockRow> {
  return {
    id,
    header,
    term,
    align: 'right',
    cell: (r) => <Change value={read(r)} pct glyph missingReason={NOT_THERE} />,
    sortValue: read,
    sizingValue: (r) => changeSizeText(read(r), '%', money),
    sizingCell: (r) => <Change value={read(r)} pct glyph missingReason={NOT_THERE} />,
  };
}

function figure(
  id: ScreenerColumnId,
  header: string,
  term: Column<StockRow>['term'],
  read: (r: StockRow) => number | null,
  show: (v: number) => string,
  reason: string,
): Column<StockRow> {
  return {
    id,
    header,
    term,
    align: 'right',
    cell: (r) => {
      const v = read(r);
      return v == null ? <Missing reason={reason} /> : show(v);
    },
    sortValue: read,
    sizingValue: (r) => {
      const v = read(r);
      return v == null ? '' : show(v);
    },
  };
}

function sentimentCell(r: StockRow) {
  const { bullish, bearish, neutral, avg } = r.sentiment_7d;
  if (bullish + bearish + neutral === 0 && avg == null) return <Missing reason={NO_NEWS} />;
  return (
    <span className={styles.sentiment}>
      <span aria-hidden="true">
        <span className={`${styles.glyph} ${styles.up}`}>{'\u25B2'}</span> {bullish}
        <span className={styles.dot}> {'\u00B7'} </span>
        <span className={`${styles.glyph} ${styles.down}`}>{'\u25BC'}</span> {bearish}
      </span>
      <VisuallyHidden>{`${bullish} bullish, ${bearish} bearish`}</VisuallyHidden>
    </span>
  );
}

function modelCell(r: StockRow) {
  if (r.model == null) return <Missing reason={NO_MODEL} />;
  // Estimates that do not beat a "no change" guess are noise, so they are never drawn.
  if (!r.model.beats_baseline) return <Missing reason={NOT_BEATING} />;
  return <Change value={r.model.predicted_return_pct} pct glyph missingReason={NO_MODEL} />;
}

function deliveryCell(r: StockRow, money: MoneyFormatters) {
  if (r.delivery_pct == null) {
    return (
      <span className={styles.delivery}>
        <Missing reason={NOT_THERE} />
        <span className={styles.markSlot} />
      </span>
    );
  }
  return (
    <span className={styles.delivery}>
      {`${money.num(r.delivery_pct, 1)}%`}
      <span className={styles.markSlot}>{r.delivery_spike && <SpikeMark />}</span>
    </span>
  );
}

function definition(id: ScreenerColumnId, nifty: Spark, country: Country, money: MoneyFormatters): Column<StockRow> {
  switch (id) {
    case 'symbol':
      return {
        id,
        header: 'Symbol',
        cell: (r) => (
          <span className={styles.symbolCell}>
            <CompanyLogo url={r.logo_url} name={r.name} size={18} />
            <span className={styles.symbol}>{r.symbol}</span>
          </span>
        ),
        sortValue: (r) => r.symbol,
        sizingValue: (r) => r.symbol,
        sizingCell: (r) => (
          <span className={styles.symbolCell}>
            <CompanyLogo url={null} name={r.name} size={18} />
            <span className={styles.symbol}>{r.symbol}</span>
          </span>
        ),
        sticky: true,
        width: '128px',
        truncate: true,
        title: (r) => r.symbol,
      };
    case 'name':
      return {
        id,
        header: 'Name',
        cell: (r) => r.name,
        sortValue: (r) => r.name,
        sizingValue: (r) => r.name,
        width: '132px',
        truncate: true,
        title: (r) => r.name,
      };
    case 'close':
      return figure(id, 'Close', 'close', (r) => r.close, (v) => money.price(v), NOT_THERE);
    case 'ret_1d_pct':
      return percent(id, '1D', (r) => r.ret_1d_pct, money, 'day_change');
    case 'ret_1w_pct':
      return percent(id, '1W', (r) => r.ret_1w_pct, money);
    case 'ret_1m_pct':
      return percent(id, '1M', (r) => r.ret_1m_pct, money);
    case 'ret_1y_pct':
      return percent(id, '1Y', (r) => r.ret_1y_pct, money);
    case 'excess_1m_pts':
      return {
        id,
        header: `vs ${country.indexShort} 1M`,
        term: 'vs_nifty',
        align: 'right',
        cell: (r) => <Change value={r.excess_1m_pts} pts glyph missingReason={NOT_THERE} />,
        sortValue: (r) => r.excess_1m_pts,
        sizingValue: (r) => changeSizeText(r.excess_1m_pts, ' pts', money),
        sizingCell: (r) => <Change value={r.excess_1m_pts} pts glyph missingReason={NOT_THERE} />,
      };
    case 'rsi_14':
      return figure(id, 'RSI', 'rsi_14', (r) => r.rsi_14, (v) => money.num(v, 1), NOT_THERE);
    case 'delivery_pct':
      return {
        id,
        header: 'Delivery %',
        term: 'delivery_pct',
        align: 'right',
        cell: (r) => deliveryCell(r, money),
        sortValue: (r) => r.delivery_pct,
        sizingValue: (r) => (r.delivery_pct == null ? '' : `${money.num(r.delivery_pct, 1)}%`),
        sizingCell: (r) => deliveryCell(r, money),
      };
    case 'sentiment_7d':
      return {
        id,
        header: 'Sentiment 7D',
        term: 'sentiment_score',
        align: 'right',
        cell: sentimentCell,
        sortValue: (r) => r.sentiment_7d.avg,
        sizingValue: (r) =>
          r.sentiment_7d.bullish + r.sentiment_7d.bearish + r.sentiment_7d.neutral === 0 && r.sentiment_7d.avg == null
            ? ''
            : `\u25B2 ${r.sentiment_7d.bullish} \u00B7 \u25BC ${r.sentiment_7d.bearish}`,
        sizingCell: sentimentCell,
      };
    case 'model':
      return {
        id,
        header: 'Model',
        term: 'model_estimate',
        sortLabel: 'model estimate',
        align: 'right',
        cell: modelCell,
        // The same rule as the cell: an estimate that is not shown does not take a place in the order.
        sortValue: (r) => (r.model?.beats_baseline ? r.model.predicted_return_pct : null),
        sizingValue: (r) => (r.model?.beats_baseline ? changeSizeText(r.model.predicted_return_pct, '%', money) : ''),
        sizingCell: modelCell,
      };
    case 'pe':
      return figure(id, 'P/E', 'pe', (r) => r.pe, (v) => money.num(v, 1), NOT_YET);
    case 'market_cap':
      return figure(id, 'Market cap', 'market_cap', (r) => r.market_cap, money.big, NOT_YET);
    case 'volatility_20d_pct':
      return figure(id, 'Volatility 20D', 'volatility_20d', (r) => r.volatility_20d_pct, (v) => `${money.num(v, 1)}%`, NOT_THERE);
    case 'pos_52w':
      return figure(id, '52-week position', 'range_52w', (r) => r.pos_52w, (v) => `${money.num(v * 100, 0)}%`, NOT_THERE);
    case 'f_score':
      return figure(id, 'F-score', 'piotroski', (r) => r.f_score ?? null, (v) => `${money.num(v, 0)} of 9`, NO_F_SCORE);
    case 'magic_rank':
      return {
        id,
        header: 'Magic rank',
        term: 'magic_formula',
        align: 'right',
        cell: (r) => {
          if (r.magic_rank == null) return <Missing reason={NO_MAGIC_RANK} />;
          return r.magic_ranked != null ? `${money.num(r.magic_rank, 0)} of ${money.num(r.magic_ranked, 0)}` : money.num(r.magic_rank, 0);
        },
        sortValue: (r) => r.magic_rank ?? null,
        firstSort: 'asc',
        sizingValue: (r) => {
          if (r.magic_rank == null) return '';
          return r.magic_ranked != null ? `${money.num(r.magic_rank, 0)} of ${money.num(r.magic_ranked, 0)}` : money.num(r.magic_rank, 0);
        },
      };
    case 'spark_30':
      return {
        id,
        header: '30 sessions',
        cell: (r) => (
          <span className={styles.spark}>
            <Sparkline values={r.spark_30} niftyValues={nifty} width={SPARK_WIDTH} height={SPARK_HEIGHT} />
          </span>
        ),
        sizingCell: () => <span className={styles.sparkSizer} aria-hidden="true" />,
        sortValue: (r) => sparkChange(r.spark_30),
        // Holds the visible "30 sessions", so the name contains the words on the button (WCAG 2.5.3).
        sortLabel: '30 sessions change',
      };
    default: {
      const unreachable: never = id;
      return unreachable;
    }
  }
}

/** The watchlist star: always first, never a choice. No width: a capped cell would clip the focus ring. */
const STAR: Column<StockRow> = {
  id: 'watchlist',
  header: <VisuallyHidden>Watchlist</VisuallyHidden>,
  cell: (r) => <Star kind="stock" id={r.symbol} />,
  sizingCell: () => <span className={styles.starSizer} aria-hidden="true" />,
};

/** The table's columns for these ids (already in table order), after the star. `nifty` is the index line under each sparkline. */
export function buildColumns(ids: readonly ScreenerColumnId[], nifty: Spark, country: Country = COUNTRIES.in): Column<StockRow>[] {
  const money = moneyFor(country);
  return [STAR, ...ids.map((id) => definition(id, nifty, country, money))];
}
