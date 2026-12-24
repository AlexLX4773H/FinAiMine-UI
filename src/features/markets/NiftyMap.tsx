import { useId } from 'react';
import { EmptyState } from '../../components/EmptyState';
import type { MarketOverview } from '../../data/contract';
import { Explain } from '../glossary/Explain';
import { OverviewPanel } from './Panel';
import { MapSkeleton, Treemap, type TreemapItem, type TreemapWords } from './Treemap';
import styles from './Treemap.module.css';

const WORDS: TreemapWords = {
  size: 'Market cap',
  noSize: 'not in the warehouse yet',
  many: 'stocks',
  note: 'The movers list above gives the biggest gains and losses as text. Each tile here is a link to that stock.',
  othersTo: '/stocks',
};

const selectMap = (o: MarketOverview): TreemapItem[] =>
  o.map.map((t) => ({
    id: t.symbol, label: t.symbol, name: t.name, size: t.market_cap, ret_1d_pct: t.ret_1d_pct, to: `/stocks/${encodeURIComponent(t.symbol)}`,
  }));

/**
 * Every Nifty 50 stock as a tile: sized by market cap, coloured by the day's change, each a link to its page.
 */
export function NiftyMap() {
  const noteId = useId();
  return (
    <OverviewPanel
      title={
        <>
          {'Nifty 50 map \u00B7 size = '}
          <Explain term="market_cap">market cap</Explain>
          {' \u00B7 colour = '}
          <span className={styles.nowrap}>1-day change</span>
        </>
      }
      name="Nifty 50 map"
      describedBy={noteId}
      select={selectMap}
      isEmpty={(map) => map.length === 0}
      empty={<EmptyState title="No stocks to map yet">The map appears once the warehouse holds the Nifty 50 stocks.</EmptyState>}
      skeleton={<MapSkeleton />}
    >
      {(map) => <Treemap map={map} noteId={noteId} words={WORDS} />}
    </OverviewPanel>
  );
}
