import { useId, useMemo, useState } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { Segmented, type SegmentedOption } from '../../components/Segmented';
import type { PortfolioHolding } from '../../data/contract';
import { direction, inr, inrSigned } from '../../lib/format';
import type { MapRange } from '../../lib/prefs/schema';
import { formatMapChange, hasReturnsMap, MAP_RANGE_LABELS, PNL_STEPS, tileChange } from '../markets/mapColour';
import { PanelFrame } from '../markets/Panel';
import { MapRangePicker, Treemap, type TreemapItem, type TreemapScale, type TreemapWords } from '../markets/Treemap';
import map from '../markets/Treemap.module.css';
import { holdingPage, shortName } from './holdings';
import styles from './Portfolio.module.css';

type MapMode = 'price' | 'pnl';

const MODE_OPTIONS: ReadonlyArray<SegmentedOption<MapMode>> = [
  { value: 'price', label: 'Price change' },
  { value: 'pnl', label: 'My profit or loss' },
];

/** Panel width at which all 15 ranges fit on their own row. */
const RANGE_ROW_MIN_PANEL_WIDTH = 600;

const WORDS: TreemapWords = {
  size: 'Value',
  noSize: 'no price yet',
  many: 'holdings',
  note: 'The holdings table lists each holding and its current value.',
  othersTo: null,
};

function outcomeWord(amount: number): string {
  const dir = direction(amount, 2);
  if (dir === 'up') return 'Profit';
  if (dir === 'down') return 'Loss';
  return 'No profit or loss';
}

const PNL_SCALE: TreemapScale = {
  steps: PNL_STEPS,
  legendNote:
    'Steps at 2%, 10%, 25% and 50% (my profit or loss). Grey means under 2% either way or no percentage available. Hatched tiles show losses.',
  label: (tile) => {
    const amount = tile.profit?.amount ?? null;
    const cost = tile.profit?.cost ?? null;
    if (cost === null || amount === null) return { text: 'No buy price' };
    if (tile.change === null) return { text: inrSigned(amount) };
    return { text: formatMapChange(tile.change), extra: inrSigned(amount) };
  },
  accessibleName: (tile) => {
    const amount = tile.profit?.amount ?? null;
    const cost = tile.profit?.cost ?? null;
    if (cost === null || amount === null) return `${tile.label} No buy price`;
    const word = outcomeWord(amount);
    if (tile.change === null) {
      const why = cost === 0 ? 'Nothing was paid, so there is no percentage' : 'Percentage not available';
      return `${tile.label} ${inrSigned(amount)} · ${word} · ${why}`;
    }
    return `${tile.label} ${formatMapChange(tile.change)} ${inrSigned(amount)} · ${word}`;
  },
  tooltip: (tile) => {
    const amount = tile.profit?.amount ?? null;
    const cost = tile.profit?.cost ?? null;
    if (cost === null || amount === null) return `${tile.name} · No buy price · Value now ${inr(tile.size)}`;
    const word = outcomeWord(amount);
    if (cost === 0 && tile.change === null) {
      return `${tile.name} · ${word} ${inrSigned(amount)} · Paid ${inr(0)} · Value now ${inr(tile.size)} · Nothing was paid, so there is no percentage.`;
    }
    if (tile.change === null) {
      return `${tile.name} · ${word} ${inrSigned(amount)} · Paid ${inr(cost)} · Value now ${inr(tile.size)}`;
    }
    return `${tile.name} · ${word} ${inrSigned(amount)} (${formatMapChange(tile.change)}) · Paid ${inr(cost)} · Value now ${inr(tile.size)}`;
  },
};

/** The priced holdings as tiles: sized by value, coloured by price change or personal profit or loss. */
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
  const [mode, setMode] = useState<MapMode>('price');
  const [range, setRange] = useState<MapRange>('1D');
  const priced = useMemo(() => holdings.filter((h) => h.value !== null), [holdings]);
  const hasReturns = useMemo(() => hasReturnsMap(priced), [priced]);
  const activeRange: MapRange = hasReturns ? range : '1D';
  const noCosts = useMemo(() => priced.every((h) => h.cost === null), [priced]);
  const items = useMemo<TreemapItem[]>(
    () =>
      priced.map((h) => {
        if (mode === 'pnl') {
          return {
            id: h.key,
            label: shortName(h),
            name: h.name,
            size: h.value,
            change: h.pnl_pct,
            to: holdingPage(h),
            profit: { amount: h.pnl, cost: h.cost },
          };
        }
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
    [priced, mode, activeRange],
  );
  const note =
    mode === 'price'
      ? 'Shows the price change over the chosen time, not your own profit or loss.'
      : noCosts
        ? 'None of these holdings has a buy price, so there is nothing to colour.'
        : 'Each tile compares what your holding is worth now with what you paid for it. Only holdings with a price appear.';
  return (
    <PanelFrame
      name="Holdings map"
      title={
        <>
          {'Map · size = value · colour = '}
          <span className={map.nowrap}>{mode === 'pnl' ? 'my profit or loss' : MAP_RANGE_LABELS[activeRange]}</span>
        </>
      }
      tileId="portfolio.map"
      tileLabel="Map"
      describedBy={noteId}
      action={
        priced.length > 0 ? (
          <Segmented label="Colour by" value={mode} onValueChange={setMode} options={MODE_OPTIONS} />
        ) : undefined
      }
      onRetry={onRetry}
    >
      {items.length > 0 ? (
        <>
          {/* A row of its own: beside the switch it would push the switch sideways each time it comes and goes. */}
          {mode === 'price' && hasReturns && (
            <div className={styles.mapRange}>
              <MapRangePicker value={range} onValueChange={setRange} minFullWidth={RANGE_ROW_MIN_PANEL_WIDTH} />
            </div>
          )}
          <Treemap
            map={items}
            noteId={noteId}
            words={WORDS}
            range={activeRange}
            asOf={asOf}
            scale={mode === 'pnl' ? PNL_SCALE : undefined}
          />
          <p className={`${styles.note} ${styles.mapNote}`}>{note}</p>
        </>
      ) : (
        <EmptyState title="Nothing to map yet">Holdings appear here once they have a price.</EmptyState>
      )}
    </PanelFrame>
  );
}
