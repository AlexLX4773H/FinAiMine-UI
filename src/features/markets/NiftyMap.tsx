import { useId, useMemo, useState } from 'react';
import { useCountry, useCountryPath } from '../../app/country/CountryContext';
import { EmptyState } from '../../components/EmptyState';
import type { MapTile, MarketOverview } from '../../data/contract';
import type { MapRange } from '../../lib/prefs/schema';
import { Explain } from '../glossary/Explain';
import { hasReturnsMap, MAP_RANGE_LABELS, tileChange } from './mapColour';
import { OverviewPanel } from './Panel';
import { MapRangePicker, MapSkeleton, Treemap, type TreemapItem, type TreemapWords } from './Treemap';
import styles from './Treemap.module.css';

const WORDS: TreemapWords = {
  size: 'Market cap',
  noSize: 'not in the warehouse yet',
  many: 'stocks',
  note: 'The movers list above gives the biggest gains and losses as text. Each tile here is a link to that stock.',
  othersTo: '/stocks',
};

interface MapSlice {
  rows: readonly MapTile[];
  hasReturns: boolean;
  asOf: string | null;
}

const selectMap = (o: MarketOverview): MapSlice => ({
  rows: o.map,
  hasReturns: hasReturnsMap(o.map),
  asOf: o.as_of,
});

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

function MapBody({ slice, noteId, range }: { slice: MapSlice; noteId: string; range: MapRange }) {
  const countryPath = useCountryPath();
  const items = useMemo(() => toTreemapItems(slice.rows, range, countryPath), [slice.rows, range, countryPath]);
  const words = useMemo<TreemapWords>(() => ({ ...WORDS, othersTo: countryPath('/stocks') }), [countryPath]);
  return <Treemap map={items} noteId={noteId} words={words} range={range} asOf={slice.asOf} />;
}

/**
 * Every Nifty 50 stock as a tile: sized by market cap, coloured by the chosen range's change, each a link to its page.
 */
export function NiftyMap() {
  const country = useCountry();
  const noteId = useId();
  const [range, setRange] = useState<MapRange>('1D');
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
      select={selectMap}
      isEmpty={(slice) => slice.rows.length === 0}
      empty={<EmptyState title="No stocks to map yet">{`The map appears once the warehouse holds the ${country.indexName} stocks.`}</EmptyState>}
      skeleton={<MapSkeleton />}
      action={(slice) => (slice.hasReturns ? <MapRangePicker value={range} onValueChange={setRange} /> : null)}
    >
      {(slice) => <MapBody slice={slice} noteId={noteId} range={slice.hasReturns ? range : '1D'} />}
    </OverviewPanel>
  );
}
