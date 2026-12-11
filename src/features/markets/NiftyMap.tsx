import { useId, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Tip } from '../../app/layout/Tip';
import { EmptyState } from '../../components/EmptyState';
import { Skeleton } from '../../components/Skeleton';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { MapTile } from '../../data/contract';
import { inrBig, pct } from '../../lib/format';
import { Explain } from '../glossary/Explain';
import { CLIP_PCT, LEGEND_SWATCHES, tileColour } from './mapColour';
import styles from './NiftyMap.module.css';
import { OverviewPanel } from './Panel';
import { squarify } from './squarify';
import { useElementSize, type Size } from './useElementSize';

/** What the layout assumes until the element has a size (and in a test DOM, which has none). */
const FALLBACK: Size = { width: 1000, height: 500 };

const MISSING = '\u2014';
const MINUS = '\u2212';

type LabelMode = 'full' | 'line' | 'none';

/** Rough text widths in px at the tile's font sizes: a symbol is 12px semibold capitals, the change 11px. */
const SYMBOL_CHAR = 8;
const CHANGE_CHAR = 6.6;
const LABEL_PAD = 10;
const FULL_MIN_HEIGHT = 36;
const LINE_MIN_HEIGHT = 20;
const LARGE_MIN_WIDTH = 130;
const LARGE_MIN_HEIGHT = 72;

/** Two lines when there is room, one line (symbol and change side by side) when the tile is wide and short, none when it is small. */
function labelMode(width: number, height: number, symbol: string, change: string): LabelMode {
  const symbolWidth = symbol.length * SYMBOL_CHAR + LABEL_PAD;
  const changeWidth = change.length * CHANGE_CHAR + LABEL_PAD;
  if (width >= Math.max(symbolWidth, changeWidth) && height >= FULL_MIN_HEIGHT) return 'full';
  if (width >= symbolWidth + changeWidth && height >= LINE_MIN_HEIGHT) return 'line';
  return 'none';
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const usableCap = (cap: number | null): cap is number => cap != null && Number.isFinite(cap) && cap > 0;

interface Placed {
  tile: MapTile;
  /** The size is the median, because the stock's own market cap is not in the warehouse. */
  stoodIn: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Sizes by market cap; a stock without one gets the median size. Edges are whole pixels so neighbours meet cleanly. */
function layout(map: readonly MapTile[], size: Size): Placed[] {
  const stand = median(map.map((t) => t.market_cap).filter(usableCap)) ?? 1;
  const byId = new Map(map.map((t) => [t.symbol, t]));
  const items = map.map((t) => ({ id: t.symbol, value: usableCap(t.market_cap) ? t.market_cap : stand }));
  return squarify(items, { x: 0, y: 0, w: size.width, h: size.height }).map((rect) => {
    const left = Math.round(rect.x);
    const top = Math.round(rect.y);
    return {
      tile: byId.get(rect.id) as MapTile,
      stoodIn: !usableCap((byId.get(rect.id) as MapTile).market_cap),
      left,
      top,
      width: Math.round(rect.x + rect.w) - left,
      height: Math.round(rect.y + rect.h) - top,
    };
  });
}

function tooltipText(p: Placed): string {
  const change = p.tile.ret_1d_pct == null ? `Change ${MISSING}` : pct(p.tile.ret_1d_pct, 2);
  const cap = p.stoodIn ? `Market cap ${MISSING} (not in the warehouse yet; drawn at the median size)` : `Market cap ${inrBig(p.tile.market_cap)}`;
  return `${p.tile.name} \u00B7 ${change} \u00B7 ${cap}`;
}

function Tile({ placed }: { placed: Placed }) {
  const { tile, width, height } = placed;
  const colour = tileColour(tile.ret_1d_pct);
  const change = tile.ret_1d_pct == null ? MISSING : pct(tile.ret_1d_pct, 2);
  const mode = labelMode(width, height, tile.symbol, change);
  const name = tile.ret_1d_pct == null ? `${tile.symbol}, change not available` : `${tile.symbol} ${change}`;
  const large = width >= LARGE_MIN_WIDTH && height >= LARGE_MIN_HEIGHT;
  return (
    <li className={styles.cell} style={{ left: placed.left, top: placed.top, width, height }}>
      <Tip label={tooltipText(placed)} side="top">
        <Link
          to={`/stocks/${encodeURIComponent(tile.symbol)}`}
          className={styles.tile}
          aria-label={name}
          data-step={colour.step}
          data-label={mode}
          data-large={large || undefined}
          style={{ background: colour.background, color: colour.color }}
        >
          {mode !== 'none' && (
            <>
              <span className={styles.symbol}>{tile.symbol}</span>
              <span className={styles.change}>{change}</span>
            </>
          )}
        </Link>
      </Tip>
    </li>
  );
}

function Legend() {
  return (
    <div className={styles.legend} role="group" aria-label="Colour scale">
      <div className={styles.scale}>
        <span className={styles.swatches} aria-hidden="true">
          {LEGEND_SWATCHES.map((s, i) => (
            <span key={i} className={styles.swatch} data-testid="swatch" style={{ background: s.background }} />
          ))}
        </span>
        <span className={styles.ends}>
          <span>{`${MINUS}${CLIP_PCT}% or less`}</span>
          <span>{`+${CLIP_PCT}% or more`}</span>
        </span>
      </div>
      <span className={styles.legendNote}>Grey: under 0.25% either way, or no change figure.</span>
    </div>
  );
}

function MapBody({ map, noteId }: { map: readonly MapTile[]; noteId: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const size = useElementSize(ref, FALLBACK);
  const placed = useMemo(() => layout(map, size), [map, size]);
  return (
    <>
      <VisuallyHidden>
        <span id={noteId}>
          The movers list above gives the biggest gains and losses as text. Each tile here is a link to that stock.
        </span>
      </VisuallyHidden>
      <ul ref={ref} className={styles.map} role="list">
        {placed.map((p) => (
          <Tile key={p.tile.symbol} placed={p} />
        ))}
      </ul>
      <Legend />
    </>
  );
}

function MapSkeleton() {
  return (
    <div aria-hidden="true">
      <div className={styles.map}>
        <Skeleton width="100%" height="100%" />
      </div>
    </div>
  );
}

/**
 * Every Nifty 50 stock as a tile: sized by market cap, coloured by the day's change, each a link to its page.
 * Tab order follows size, largest first. A tile too small for its text keeps its name for screen readers and its tooltip.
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
      describedBy={noteId}
      select={(o) => o.map}
      isEmpty={(map) => map.length === 0}
      empty={<EmptyState title="No stocks to map yet">The map appears once the warehouse holds the Nifty 50 stocks.</EmptyState>}
      skeleton={<MapSkeleton />}
    >
      {(map) => <MapBody map={map} noteId={noteId} />}
    </OverviewPanel>
  );
}
