import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Country } from '../../app/country/country';
import { useCountry, useCountryPath } from '../../app/country/CountryContext';
import { useBand } from '../../app/layout/bands';
import button from '../../components/button.module.css';
import { EmptyState } from '../../components/EmptyState';
import type { MapTile, MarketOverview } from '../../data/contract';
import { useMoney } from '../../lib/money';
import type { MapRange } from '../../lib/prefs/schema';
import { Explain } from '../glossary/Explain';
import { hasReturnsMap, MAP_RANGE_LABELS, tileChange } from './mapColour';
import { OverviewPanel } from './Panel';
import { MapRangePicker, MapSkeleton, Treemap, type TreemapItem, type TreemapWords } from './Treemap';
import styles from './Treemap.module.css';

const TOP_LIMIT = 100;

const WORDS: TreemapWords = {
  size: 'Market cap',
  noSize: 'not in the warehouse yet',
  many: 'stocks',
  note: 'The movers list above gives the biggest gains and losses as text. Each tile here is a link to that stock.',
  othersTo: '/stocks',
};

const usableCap = (cap: number | null): cap is number => cap != null && Number.isFinite(cap) && cap > 0;

/** Picks the largest `limit` rows by market cap; unknown caps sort last, ties by symbol. */
function topByMarketCap(rows: readonly MapTile[], limit: number): readonly MapTile[] {
  if (rows.length <= limit) return rows;
  return [...rows]
    .sort((a, b) => {
      const aCap = a.market_cap;
      const bCap = b.market_cap;
      const aOk = usableCap(aCap);
      const bOk = usableCap(bCap);
      if (aOk !== bOk) return aOk ? -1 : 1;
      if (aOk && bOk && bCap !== aCap) return bCap - aCap;
      return a.symbol.localeCompare(b.symbol);
    })
    .slice(0, limit);
}

interface MapSlice {
  rows: readonly MapTile[];
  hasReturns: boolean;
  asOf: string | null;
}

/**
 * Keeps only tiles belonging to `indexId` when index membership is present on the response.
 * While `maps` is null or absent on every tile (older server, or list not read yet), shows all tiles.
 */
function filterByIndex(rows: readonly MapTile[], indexId: Country['indexId']): readonly MapTile[] {
  if (!rows.some((t) => Array.isArray(t.maps))) return rows;
  return rows.filter((t) => Array.isArray(t.maps) && t.maps.includes(indexId));
}

function selectMapFor(indexId: Country['indexId']): (o: MarketOverview) => MapSlice {
  return (o) => {
    const rows = filterByIndex(o.map, indexId);
    return {
      rows,
      hasReturns: hasReturnsMap(rows),
      asOf: o.as_of,
    };
  };
}

const SELECT_MAP: Record<Country['indexId'], (o: MarketOverview) => MapSlice> = {
  nifty50: selectMapFor('nifty50'),
  sp500: selectMapFor('sp500'),
};

function toTreemapItems(rows: readonly MapTile[], range: MapRange, countryPath: (path: string) => string): TreemapItem[] {
  return rows.map((t) => {
    const resolved = tileChange(t, t.ret_1d_pct, range);
    return {
      id: t.symbol,
      label: t.symbol,
      name: t.name,
      size: t.market_cap,
      change: resolved.value,
      missingReason: resolved.explicitNull ? 'history too short' : undefined,
      to: countryPath(`/stocks/${encodeURIComponent(t.symbol)}`),
    };
  });
}

function MapBody({
  slice,
  noteId,
  range,
  showAll,
  onToggleShowAll,
}: {
  slice: MapSlice;
  noteId: string;
  range: MapRange;
  showAll: boolean;
  onToggleShowAll: () => void;
}) {
  const countryPath = useCountryPath();
  const money = useMoney();
  const phone = useBand() === 'mobile';
  const exceedsLimit = slice.rows.length > TOP_LIMIT;
  // A phone has no room for hundreds of tiles a finger can hit: nearly all would merge into Others. It links to the list.
  const all = showAll && !phone;
  const shownRows = useMemo(
    () => (exceedsLimit && !all ? topByMarketCap(slice.rows, TOP_LIMIT) : slice.rows),
    [slice.rows, exceedsLimit, all],
  );
  const items = useMemo(() => toTreemapItems(shownRows, range, countryPath), [shownRows, range, countryPath]);
  const words = useMemo<TreemapWords>(() => ({ ...WORDS, othersTo: countryPath('/stocks') }), [countryPath]);
  return (
    <>
      <Treemap map={items} noteId={noteId} words={words} range={range} asOf={slice.asOf} />
      {exceedsLimit && (
        <div className={styles.limitBar}>
          <span className={styles.limitText}>
            {all
              ? `All ${money.num(slice.rows.length)} stocks`
              : `The ${money.num(TOP_LIMIT)} largest of ${money.num(slice.rows.length)} stocks`}
          </span>
          {phone ? (
            <Link className={button.tool} style={{ textDecoration: 'none' }} to={countryPath('/stocks')}>
              See all stocks
            </Link>
          ) : (
            <button type="button" className={button.tool} aria-expanded={all} onClick={onToggleShowAll}>
              {all ? `Show the ${money.num(TOP_LIMIT)} largest` : 'Show all'}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Every stock in the country's index as a tile: sized by market cap, coloured by the chosen range's change, each a link to its page.
 * While `maps` is null or absent on the tiles, shows all tracked stocks. Filters before the 100-stock cap; when more than 100
 * index stocks remain, defaults to the 100 largest by market cap with a toggle to show all (on a phone, a link to the full list).
 */
export function NiftyMap() {
  const country = useCountry();
  const noteId = useId();
  const [range, setRange] = useState<MapRange>('1D');
  const [showAll, setShowAll] = useState(false);
  const rangeLabel = MAP_RANGE_LABELS[range];
  return (
    <OverviewPanel
      title={
        <>
          {`${country.indexName} map \u00B7 size = `}
          <Explain term="market_cap">market cap</Explain>
          {' \u00B7 colour = '}
          <span className={styles.nowrap}>{rangeLabel}</span>
        </>
      }
      name={`${country.indexName} map`}
      tileId="markets.map"
      tileLabel={`${country.indexName} map`}
      describedBy={noteId}
      select={SELECT_MAP[country.indexId]}
      isEmpty={(slice) => slice.rows.length === 0}
      empty={<EmptyState title="No stocks to map yet">{`The map appears once the warehouse holds the ${country.indexName} stocks.`}</EmptyState>}
      skeleton={<MapSkeleton />}
      action={(slice) => (slice.hasReturns ? <MapRangePicker value={range} onValueChange={setRange} /> : null)}
    >
      {(slice) => (
        <MapBody
          slice={slice}
          noteId={noteId}
          range={slice.hasReturns ? range : '1D'}
          showAll={showAll}
          onToggleShowAll={() => setShowAll((prev) => !prev)}
        />
      )}
    </OverviewPanel>
  );
}
