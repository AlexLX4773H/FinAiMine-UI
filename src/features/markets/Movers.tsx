import * as Tabs from '@radix-ui/react-tabs';
import { ArrowRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Country } from '../../app/country/country';
import { useCountry, useCountryPath } from '../../app/country/CountryContext';
import { useBand } from '../../app/layout/bands';
import { CompanyLogo } from '../../components/CompanyLogo';
import { Change } from '../../components/Change';
import { DataTable, type Column } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { Missing } from '../../components/Missing';
import { Skeleton } from '../../components/Skeleton';
import { Sparkline } from '../../components/Sparkline';
import { SpikeMark } from '../../components/SpikeMark';
import { Star } from '../../components/Star';
import type { MarketOverview, StockRow } from '../../data/contract';
import { moneyFor, type MoneyFormatters } from '../../lib/money';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { Explain } from '../glossary/Explain';
import styles from './Movers.module.css';
import { OverviewPanel } from './Panel';

type ListId = 'gainers' | 'losers' | 'delivery_spikes' | 'most_news';

interface ListInfo {
  id: ListId;
  label: string;
  /** Said when the list has no rows. */
  empty: { title: string; message: string };
}

function listsFor(country: Country, totalStocks: number): ListInfo[] {
  const countWord = totalStocks > 0 ? `the ${moneyFor(country).num(totalStocks)}` : 'the tracked stocks';
  const lists: ListInfo[] = [
    { id: 'gainers', label: 'Gainers', empty: { title: 'No stock rose in the last session', message: `Gainers appear when at least one of ${countWord} closes up.` } },
    { id: 'losers', label: 'Losers', empty: { title: 'No stock fell in the last session', message: `Losers appear when at least one of ${countWord} closes down.` } },
  ];
  if (country.hasDelivery) {
    lists.push({
      id: 'delivery_spikes',
      label: 'Delivery spikes',
      empty: { title: 'No delivery spikes in the last session', message: 'A stock shows here when buyers took delivery of far more of its shares than usual.' },
    });
  }
  lists.push({
    id: 'most_news',
    label: 'Most in the news',
    empty: { title: 'No stock had news in the last session', message: 'Stocks appear here once articles about them have been scored.' },
  });
  return lists;
}

const SPARK_WIDTH = 96;
const SPARK_HEIGHT = 28;
const SESSIONS = 30;
const NOT_THERE = 'Not in the warehouse for this session';

/** The index's last 30 closes, so each row's line can be drawn over it. */
function niftySpark(overview: MarketOverview): Array<number | null> {
  return overview.nifty.bars_1y.slice(-SESSIONS).map((b) => b.close);
}

type Slice = { movers: MarketOverview['movers']; spark: Array<number | null>; totalStocks: number };

function columns(
  compact: boolean,
  list: ListId,
  spark: Array<number | null>,
  country: Country,
  money: MoneyFormatters,
): Column<StockRow>[] {
  const symbol: Column<StockRow> = {
    id: 'symbol',
    header: 'Symbol',
    cell: (r) => (
      <span className={styles.symbolCell}>
        <CompanyLogo url={r.logo_url} name={r.name} />
        <span className={styles.symbol}>{r.symbol}</span>
      </span>
    ),
    // Phone: as wide as the longest symbol needs. Otherwise a cap, so a long one is cut with its full name on hover.
    width: compact ? undefined : '148px',
    truncate: !compact,
    title: (r) => r.symbol,
  };
  const close: Column<StockRow> = {
    id: 'close',
    header: <Explain term="close">Close</Explain>,
    cell: (r) => (r.close == null ? <Missing reason={NOT_THERE} /> : money.price(r.close)),
    align: 'right',
  };
  const day: Column<StockRow> = {
    id: 'day',
    header: <Explain term="day_change">1D</Explain>,
    cell: (r) => <Change value={r.ret_1d_pct} pct glyph missingReason={NOT_THERE} />,
    align: 'right',
  };
  const line: Column<StockRow> = {
    id: 'spark',
    header: '30 sessions',
    cell: (r) => (
      <span className={styles.spark}>
        <Sparkline values={r.spark_30} niftyValues={spark} width={SPARK_WIDTH} height={SPARK_HEIGHT} />
      </span>
    ),
    width: `${SPARK_WIDTH + 24}px`,
  };
  const star: Column<StockRow> = {
    id: 'watch',
    header: <VisuallyHidden>Watchlist</VisuallyHidden>,
    cell: (r) => (
      <span className={styles.star}>
        <Star kind="stock" id={r.symbol} />
      </span>
    ),
    width: '56px',
  };
  const delivery: Column<StockRow> = {
    id: 'delivery',
    header: <Explain term="delivery_pct">Delivery</Explain>,
    cell: (r) =>
      r.delivery_pct == null ? (
        <span className={styles.delivery}>
          <Missing reason={NOT_THERE} />
          <span className={styles.markSlot} />
        </span>
      ) : (
        <span className={styles.delivery}>
          {`${money.num(r.delivery_pct, 1)}%`}
          {/* The mark's slot is there on every row, so the figures line up whether or not it is drawn. */}
          <span className={styles.markSlot}>{r.delivery_spike && <SpikeMark />}</span>
        </span>
      ),
    align: 'right',
  };
  // A phone has no room for the line: the figures that matter are the symbol, the close and the day's move.
  // On the delivery-spikes list the delivery figure is the point, so it takes the close's place.
  if (compact) return country.hasDelivery && list === 'delivery_spikes' ? [symbol, day, delivery, star] : [symbol, close, day, star];
  return [
    symbol,
    // A cap, so a long company name is cut (full name on hover) instead of pushing 1D, vs index and delivery off to a sideways scroll.
    { id: 'name', header: 'Name', cell: (r) => r.name, truncate: true, title: (r) => r.name, width: '224px' },
    close,
    day,
    {
      id: 'excess',
      header: <Explain term="vs_nifty">{`vs ${country.indexShort}`}</Explain>,
      cell: (r) => <Change value={r.excess_1d_pts} pts missingReason={NOT_THERE} />,
      align: 'right',
    },
    ...(country.hasDelivery ? [delivery] : []),
    line,
    star,
  ];
}

function MoversTable({ slice, list }: { slice: Slice; list: ListInfo }) {
  const navigate = useNavigate();
  const country = useCountry();
  const countryPath = useCountryPath();
  const money = useMemo(() => moneyFor(country), [country]);
  const compact = useBand() === 'mobile';
  const rows = slice.movers[list.id];
  const cols = useMemo(() => columns(compact, list.id, slice.spark, country, money), [compact, list.id, slice.spark, country, money]);
  if (rows.length === 0) return <EmptyState title={list.empty.title}>{list.empty.message}</EmptyState>;
  return (
    <DataTable
      label={list.label}
      columns={cols}
      rows={rows}
      getKey={(r) => r.symbol}
      onRowActivate={(r) => void navigate(countryPath(`/stocks/${encodeURIComponent(r.symbol)}`))}
    />
  );
}

function MoversSkeleton() {
  return (
    <div className={styles.skeleton} aria-hidden="true">
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton key={i} height={20} />
      ))}
    </div>
  );
}

/** The same function every render, so the slice (and the columns built from it) is kept between renders. */
const selectMovers = (o: MarketOverview): Slice => ({ movers: o.movers, spark: niftySpark(o), totalStocks: o.map.length });

/** Ranked lists of ten, one at a time. A row opens its stock; the star beside it keeps it on the watchlist. */
export function Movers() {
  const country = useCountry();
  const countryPath = useCountryPath();
  const [active, setActive] = useState<ListId>('gainers');
  return (
    <OverviewPanel
      name="Movers"
      title="Movers"
      tileId="markets.movers"
      tileLabel="Movers"
      className={styles.panel}
      select={selectMovers}
      empty={null}
      skeleton={<MoversSkeleton />}
    >
      {(slice) => {
        const lists = listsFor(country, slice.totalStocks);
        const current = lists.some((l) => l.id === active) ? active : 'gainers';
        return (
          <Tabs.Root value={current} onValueChange={(v) => setActive(v as ListId)} className={styles.tabs}>
            <Tabs.List className={styles.list} aria-label="Movers">
              {lists.map((l) => (
                <Tabs.Trigger key={l.id} value={l.id} className={styles.tab}>
                  {l.id === 'delivery_spikes' && <SpikeMark label={false} />}
                  {l.label}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            {lists.map((l) => (
              <Tabs.Content key={l.id} value={l.id} className={styles.content}>
                <MoversTable slice={slice} list={l} />
              </Tabs.Content>
            ))}
            <div className={styles.more}>
              <Link to={countryPath('/stocks')} className={styles.seeAll}>
                See all in Stocks
                <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
              </Link>
            </div>
          </Tabs.Root>
        );
      }}
    </OverviewPanel>
  );
}
