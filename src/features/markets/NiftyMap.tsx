import { useId, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useBand } from '../../app/layout/bands';
import { Tip } from '../../app/layout/Tip';
import { EmptyState } from '../../components/EmptyState';
import { Skeleton } from '../../components/Skeleton';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { MapTile, MarketOverview } from '../../data/contract';
import { inrBig, pct } from '../../lib/format';
import { Explain } from '../glossary/Explain';
import { CLIP_PCT, LEGEND_SWATCHES, NEUTRAL, STEP_FROM, tileColour } from './mapColour';
import styles from './NiftyMap.module.css';
import { OverviewPanel } from './Panel';
import { squarify, type Rect } from './squarify';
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

/** The tile that stands for every stock too small to be tapped on a phone. Its id cannot be a symbol. */
const OTHERS_ID = 'others:';
/**
 * On a phone no tile is allowed a short side under this many px: smaller ones are merged into Others.
 * A tile is drawn 1px inside its cell on every side, so 26px of cell leaves the 24px a link needs to be hit (WCAG 2.5.8).
 * A wide screen keeps every tile, because the area is the data (market cap): the exception 2.5.8 makes for an essential presentation.
 */
export const MIN_TILE_SIDE = 26;
/** The map's shape on a phone (4:7 across the panel's inner width), for a DOM that has no layout. */
const PHONE_FALLBACK: Size = { width: 326, height: 571 };

interface Placed {
  id: string;
  /** The stock, or null for the merged Others tile. */
  tile: MapTile | null;
  /** The stocks an Others tile stands for. */
  merged: MapTile[];
  /** The size is the median, because the stock's own market cap is not in the warehouse. */
  stoodIn: boolean;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The shorter side as it will be drawn, in whole pixels. */
function shortSide(r: Rect): number {
  return Math.min(Math.round(r.x + r.w) - Math.round(r.x), Math.round(r.y + r.h) - Math.round(r.y));
}

/**
 * Sizes by market cap; a stock without one gets the median size. Edges are whole pixels so neighbours meet cleanly.
 * With a `minSide`, stocks whose tile would be thinner than that are merged into one Others tile and the map is laid
 * out again, so Others has real area (and so does everything else).
 */
function layout(map: readonly MapTile[], size: Size, minSide: number): Placed[] {
  const stand = median(map.map((t) => t.market_cap).filter(usableCap)) ?? 1;
  const valueOf = (t: MapTile) => (usableCap(t.market_cap) ? t.market_cap : stand);
  const bySymbol = new Map(map.map((t) => [t.symbol, t]));
  const bounds = { x: 0, y: 0, w: size.width, h: size.height };
  const merged = new Set<string>();

  let rects = squarify(map.map((t) => ({ id: t.symbol, value: valueOf(t) })), bounds);
  while (minSide > 0) {
    const thin = rects.filter((r) => r.id !== OTHERS_ID && shortSide(r) < minSide);
    const others = rects.find((r) => r.id === OTHERS_ID);
    // Stocks that are too thin go in; if Others is itself too thin, the smallest tile that is left joins it.
    let join = thin.map((r) => r.id);
    if (join.length === 0 && others && shortSide(others) < minSide) {
      const smallest = rects.filter((r) => r.id !== OTHERS_ID).sort((a, b) => a.w * a.h - b.w * b.h)[0];
      if (smallest) join = [smallest.id];
    }
    if (join.length === 0) break;
    join.forEach((id) => merged.add(id));
    const items = map.filter((t) => !merged.has(t.symbol)).map((t) => ({ id: t.symbol, value: valueOf(t) }));
    const mergedValue = [...merged].reduce((sum, id) => sum + valueOf(bySymbol.get(id) as MapTile), 0);
    rects = squarify([...items, { id: OTHERS_ID, value: mergedValue }], bounds);
  }

  const mergedTiles = [...merged].map((id) => bySymbol.get(id) as MapTile);
  return rects.map((rect) => {
    const left = Math.round(rect.x);
    const top = Math.round(rect.y);
    const tile = rect.id === OTHERS_ID ? null : (bySymbol.get(rect.id) as MapTile);
    return {
      id: rect.id,
      tile,
      merged: tile ? [] : mergedTiles,
      stoodIn: tile ? !usableCap(tile.market_cap) : false,
      left,
      top,
      width: Math.round(rect.x + rect.w) - left,
      height: Math.round(rect.y + rect.h) - top,
    };
  });
}

function othersName(p: Placed): string {
  const symbols = p.merged.map((t) => t.symbol).sort();
  // Starts with what the tile says ("Others", "19 stocks"), so the name holds the visible text (WCAG 2.5.3).
  return `Others ${p.merged.length} stocks: ${symbols.join(', ')}`;
}

function tooltipText(p: Placed): string {
  if (!p.tile) return `${othersName(p)} \u00B7 too small to show on their own, so they share one tile`;
  const change = p.tile.ret_1d_pct == null ? `Change ${MISSING}` : pct(p.tile.ret_1d_pct, 2);
  const cap = p.stoodIn ? `Market cap ${MISSING} (not in the warehouse yet; drawn at the median size)` : `Market cap ${inrBig(p.tile.market_cap)}`;
  return `${p.tile.name} \u00B7 ${change} \u00B7 ${cap}`;
}

/** The merged tile: neutral, because it holds many stocks that moved differently. It links to the full list. */
function OthersTile({ placed }: { placed: Placed }) {
  const { width, height } = placed;
  // "Others" over "19 stocks": two short lines, so it fits a tile too narrow for one long one.
  const fits = width >= 'Others'.length * SYMBOL_CHAR + LABEL_PAD && height >= FULL_MIN_HEIGHT;
  return (
    <li className={styles.cell} style={{ left: placed.left, top: placed.top, width, height }}>
      <Tip label={tooltipText(placed)} side="top">
        <Link
          to="/stocks"
          className={styles.tile}
          aria-label={othersName(placed)}
          data-step={0}
          data-others="true"
          data-label={fits ? 'full' : 'none'}
          style={{ background: NEUTRAL.background, color: NEUTRAL.color }}
        >
          {fits && (
            <>
              <span className={styles.symbol}>Others</span>{' '}
              <span className={styles.change}>{`${placed.merged.length} stocks`}</span>
            </>
          )}
        </Link>
      </Tip>
    </li>
  );
}

function Tile({ placed }: { placed: Placed }) {
  const { tile, width, height } = placed;
  if (!tile) return <OthersTile placed={placed} />;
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
          data-pole={colour.pole ?? undefined}
          data-ink={colour.text}
          data-label={mode}
          data-large={large || undefined}
          style={{ background: colour.background, color: colour.color }}
        >
          {mode !== 'none' && (
            <>
              <span className={styles.symbol}>{tile.symbol}</span>{' '}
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
            <span key={i} className={styles.swatch} data-testid="swatch" data-pole={s.pole ?? undefined} data-ink={s.text} style={{ background: s.background }} />
          ))}
        </span>
        <span className={styles.ends}>
          <span>{`${MINUS}${CLIP_PCT}% or less`}</span>
          <span>{`+${CLIP_PCT}% or more`}</span>
        </span>
      </div>
      <span className={styles.legendNote}>
        {`Steps at ${STEP_FROM.slice(0, -1).map((v) => `${v}%`).join(', ')} and ${STEP_FROM[STEP_FROM.length - 1]}%. Grey: under ${STEP_FROM[0]}% either way, or no change figure. Hatched: down.`}
      </span>
    </div>
  );
}

function MapBody({ map, noteId }: { map: readonly MapTile[]; noteId: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const phone = useBand() === 'mobile';
  const size = useElementSize(ref, phone ? PHONE_FALLBACK : FALLBACK);
  const placed = useMemo(() => layout(map, size, phone ? MIN_TILE_SIDE : 0), [map, size, phone]);
  return (
    <>
      <VisuallyHidden>
        <span id={noteId}>
          The movers list above gives the biggest gains and losses as text. Each tile here is a link to that stock.
        </span>
      </VisuallyHidden>
      <ul ref={ref} className={styles.map} role="list">
        {placed.map((p) => (
          <Tile key={p.id} placed={p} />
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
      <div className={styles.legendReserve} />
    </div>
  );
}

const selectMap = (o: MarketOverview) => o.map;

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
      name="Nifty 50 map"
      describedBy={noteId}
      select={selectMap}
      isEmpty={(map) => map.length === 0}
      empty={<EmptyState title="No stocks to map yet">The map appears once the warehouse holds the Nifty 50 stocks.</EmptyState>}
      skeleton={<MapSkeleton />}
    >
      {(map) => <MapBody map={map} noteId={noteId} />}
    </OverviewPanel>
  );
}
