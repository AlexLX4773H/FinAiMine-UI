import { useMemo, useState } from 'react';
import { useBand } from '../../app/layout/bands';
import { Change } from '../../components/Change';
import { DataTable, type Column, type SortState } from '../../components/DataTable';
import { Missing } from '../../components/Missing';
import { Sparkline } from '../../components/Sparkline';
import type { PortfolioHolding, PortfolioOverview } from '../../data/contract';
import { inr, navFmt, num, shortDate } from '../../lib/format';
import { PanelFrame } from '../markets/Panel';
import { HoldingName } from './HoldingName';
import styles from './Portfolio.module.css';

const NO_COST = "The file didn't say what was paid";
const NO_CHANGE = 'No earlier price to compare with';
const NO_PRICES: Record<NonNullable<PortfolioHolding['reason']>, string> = {
  not_tracked: 'Not tracked yet, so there are no prices for it',
  waiting: 'Tracked. Its prices load with the next daily refresh',
  old_price: 'Its last price is over 10 days old, so it is not used',
};
const SPARK_WIDTH = 72;

const noPrice = (h: PortfolioHolding) => (h.reason ? NO_PRICES[h.reason] : 'No price yet');

/** Up to four decimals for fund units, none forced on whole shares. */
const units = (v: number) => num(v, Number.isInteger(v) ? 0 : Math.min(4, (String(v).split('.')[1] ?? '').length));

/** The session most of its kind is priced at: a price from another day says so. */
const usualDate = (h: PortfolioHolding, data: PortfolioOverview) => (h.scheme_code ? data.fund_date : data.stock_date);

function columns(data: PortfolioOverview, compact: boolean): Column<PortfolioHolding>[] {
  const name: Column<PortfolioHolding> = {
    id: 'name',
    header: 'Holding',
    cell: (h) => <HoldingName holding={h} />,
    sortValue: (h) => h.symbol ?? h.name,
    width: compact ? '148px' : '220px',
    sticky: true,
  };
  const value: Column<PortfolioHolding> = {
    id: 'value',
    header: 'Value',
    align: 'right',
    cell: (h) => (h.value === null ? <Missing reason={noPrice(h)} /> : inr(h.value, 0)),
    sortValue: (h) => h.value,
  };
  const day: Column<PortfolioHolding> = {
    id: 'day',
    header: '1D',
    term: 'day_change',
    align: 'right',
    cell: (h) => <Change value={h.day_pct} pct glyph missingReason={h.price === null ? noPrice(h) : NO_CHANGE} />,
    sortValue: (h) => h.day_pct,
  };
  const pnl: Column<PortfolioHolding> = {
    id: 'pnl',
    header: 'Profit or loss',
    align: 'right',
    cell: (h) =>
      h.pnl === null ? (
        <Missing reason={h.price === null ? noPrice(h) : NO_COST} />
      ) : (
        <span className={styles.stacked}>
          <Change value={h.pnl} rupees dp={0} />
          <span className={styles.small}>
            <Change value={h.pnl_pct} pct missingReason="Nothing was paid for it" />
          </span>
        </span>
      ),
    sortValue: (h) => h.pnl,
  };
  const quantity: Column<PortfolioHolding> = {
    id: 'quantity', header: 'Quantity', align: 'right', cell: (h) => units(h.quantity), sortValue: (h) => h.quantity,
  };
  const average: Column<PortfolioHolding> = {
    id: 'average',
    header: 'Average cost',
    align: 'right',
    cell: (h) => (h.average_cost === null ? <Missing reason={NO_COST} /> : inr(h.average_cost)),
    sortValue: (h) => h.average_cost,
  };
  const price: Column<PortfolioHolding> = {
    id: 'price',
    header: 'Latest price',
    align: 'right',
    cell: (h) =>
      h.price === null ? (
        <Missing reason={noPrice(h)} />
      ) : (
        <span className={styles.stacked}>
          {h.scheme_code ? navFmt(h.price) : inr(h.price)}
          {h.price_date !== usualDate(h, data) && <span className={styles.small}>{shortDate(h.price_date)}</span>}
        </span>
      ),
    sortValue: (h) => h.price,
  };
  if (compact) return [name, value, day, pnl, quantity, average, price];
  return [
    name,
    quantity,
    average,
    price,
    value,
    day,
    pnl,
    {
      id: 'weight',
      header: 'Share',
      align: 'right',
      cell: (h) => (h.weight_pct === null ? <Missing reason={noPrice(h)} /> : `${num(h.weight_pct, 1)}%`),
      sortValue: (h) => h.weight_pct,
    },
    {
      id: 'spark',
      header: '30 sessions',
      cell: (h) => <Sparkline values={h.spark_30} width={SPARK_WIDTH} height={28} />,
      width: `${SPARK_WIDTH + 24}px`,
    },
  ];
}

/** Every holding with what it is worth now and what was paid, largest first until another column is chosen. */
export function HoldingsTable({ data, onRetry }: { data: PortfolioOverview; onRetry: () => void }) {
  const [sort, setSort] = useState<SortState>({ id: 'value', dir: 'desc' });
  const compact = useBand() === 'mobile';
  const cols = useMemo(() => columns(data, compact), [data, compact]);
  return (
    <PanelFrame
      name="Holdings"
      title={`Holdings · ${num(data.holdings_total)}`}
      tileId="portfolio.holdings"
      tileLabel="Holdings"
      className={styles.table}
      onRetry={onRetry}
    >
      <DataTable label="Holdings" columns={cols} rows={data.holdings} getKey={(h) => h.key} sort={sort} onSortChange={setSort} />
    </PanelFrame>
  );
}
