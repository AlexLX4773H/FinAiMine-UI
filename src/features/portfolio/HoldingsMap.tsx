import { useId, useMemo } from 'react';
import { EmptyState } from '../../components/EmptyState';
import type { PortfolioHolding } from '../../data/contract';
import { PanelFrame } from '../markets/Panel';
import { Treemap, type TreemapWords } from '../markets/Treemap';
import map from '../markets/Treemap.module.css';
import { holdingPage, shortName } from './holdings';

const WORDS: TreemapWords = {
  size: 'Value',
  noSize: 'no price yet',
  many: 'holdings',
  note: 'The holdings table above gives the same figures as text.',
  othersTo: null,
};

/** The priced holdings as tiles: sized by value, coloured by the latest day's change. */
export function HoldingsMap({ holdings, onRetry }: { holdings: readonly PortfolioHolding[]; onRetry: () => void }) {
  const noteId = useId();
  const items = useMemo(
    () =>
      holdings
        .filter((h) => h.value !== null)
        .map((h) => ({ id: h.key, label: shortName(h), name: h.name, size: h.value, ret_1d_pct: h.day_pct, to: holdingPage(h) })),
    [holdings],
  );
  return (
    <PanelFrame
      name="Holdings map"
      title={
        <>
          {'Map · size = value · colour = '}
          <span className={map.nowrap}>1-day change</span>
        </>
      }
      describedBy={noteId}
      onRetry={onRetry}
    >
      {items.length > 0 ? (
        <Treemap map={items} noteId={noteId} words={WORDS} />
      ) : (
        <EmptyState title="Nothing to map yet">Holdings appear here once they have a price.</EmptyState>
      )}
    </PanelFrame>
  );
}
