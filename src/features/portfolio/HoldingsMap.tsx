import { useId, useMemo, useState } from 'react';
import { EmptyState } from '../../components/EmptyState';
import type { PortfolioHolding } from '../../data/contract';
import type { MapRange } from '../../lib/prefs/schema';
import { hasReturnsMap, MAP_RANGE_LABELS, tileChange } from '../markets/mapColour';
import { PanelFrame } from '../markets/Panel';
import { MapRangePicker, Treemap, type TreemapWords } from '../markets/Treemap';
import map from '../markets/Treemap.module.css';
import { holdingPage, shortName } from './holdings';
import styles from './Portfolio.module.css';

const WORDS: TreemapWords = {
  size: 'Value',
  noSize: 'no price yet',
  many: 'holdings',
  note: 'The holdings table above gives the same figures as text.',
  othersTo: null,
};

/** The priced holdings as tiles: sized by value, coloured by the chosen range's price change. */
export function HoldingsMap({
  holdings,
  asOf,
  onRetry,
}: {
  holdings: readonly PortfolioHolding[];
  asOf?: string | null;
  onRetry: () => void;
}) {
  const noteId = useId();
  const [range, setRange] = useState<MapRange>('1D');
  const priced = useMemo(() => holdings.filter((h) => h.value !== null), [holdings]);
  const hasReturns = useMemo(() => hasReturnsMap(priced), [priced]);
  const activeRange: MapRange = hasReturns ? range : '1D';
  const items = useMemo(
    () =>
      priced.map((h) => {
        const resolved = tileChange(h, h.day_pct, activeRange);
        return {
          id: h.key,
          label: shortName(h),
          name: h.name,
          size: h.value,
          change: resolved.value,
          missingReason: resolved.explicitNull ? 'history too short' : undefined,
          to: holdingPage(h),
        };
      }),
    [priced, activeRange],
  );
  return (
    <PanelFrame
      name="Holdings map"
      title={
        <>
          {'Map · size = value · colour = '}
          <span className={map.nowrap}>{MAP_RANGE_LABELS[activeRange]}</span>
        </>
      }
      describedBy={noteId}
      action={priced.length > 0 && hasReturns ? <MapRangePicker value={range} onValueChange={setRange} /> : undefined}
      onRetry={onRetry}
    >
      {items.length > 0 ? (
        <>
          <Treemap map={items} noteId={noteId} words={WORDS} range={activeRange} asOf={asOf} />
          <p className={`${styles.note} ${styles.mapNote}`}>
            Shows the price change over the chosen time, not your own profit or loss.
          </p>
        </>
      ) : (
        <EmptyState title="Nothing to map yet">Holdings appear here once they have a price.</EmptyState>
      )}
    </PanelFrame>
  );
}
