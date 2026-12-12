// A stock's drawings, saved per user under `drawings:<SYMBOL>` (design 9.2: they belong to the stock, not to a layout).
import { useCallback, useEffect, useState } from 'react';
import { usePref } from '../../lib/prefs/usePref';
import { drawingsKey, sanitiseDrawings } from './drawings';
import type { ChartEngine } from './engine';

interface Loaded {
  engine: ChartEngine;
  key: string;
  drawings: unknown[];
}

export interface DrawingsPersistence {
  /**
   * True once this stock's saved drawings are on this chart. Nothing is drawn or saved before it: a drawing made while the
   * saved ones were still on their way would be saved over them.
   */
  ready: boolean;
  /** The saved drawings read could not be read. The chart is left without drawing tools rather than risk replacing them. */
  unreadable: boolean;
  /** The drawings that were put on the chart, for the undo history to start from. `null` until `ready`. */
  loaded: unknown[] | null;
  /** Saves these as the stock's drawings, for a change the chart did not report itself (an undo or a redo). */
  save: (drawings: unknown[]) => void;
}

/**
 * Loads the saved drawings of `symbol` onto the chart, and saves the chart's drawings whenever it reports a finished
 * change, after the saving pause (1 s). The key is the stock's: a symbol change loads that stock's drawings, and a change
 * is only ever saved under the stock it was made on, however the two race.
 */
export function useDrawingsPersistence(engine: ChartEngine | null, symbol: string): DrawingsPersistence {
  const key = drawingsKey(symbol);
  const [value, update, status] = usePref(key);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const read = status === 'ready' || status === 'saving';
  const here = engine !== null && loaded !== null && loaded.engine === engine && loaded.key === key ? loaded : null;
  const ready = here !== null;

  // The saved drawings go onto the chart once for each chart and stock. Putting them there is silent: it is not a change.
  useEffect(() => {
    if (!engine || !read || here) return;
    const drawings = sanitiseDrawings(value.overlays);
    engine.setDrawings(drawings);
    setLoaded({ engine, key, drawings });
  }, [engine, key, read, here, value]);

  // A finished change is saved under the key of the stock it was made on. `live` is false from the moment this stock is
  // left, so a late report from the chart (which by then holds another stock's drawings) is never written anywhere.
  useEffect(() => {
    if (!engine || !ready) return undefined;
    let live = true;
    const stop = engine.onDrawingsChange(() => {
      if (live) update(() => ({ overlays: sanitiseDrawings(engine.getDrawings()) }));
    });
    return () => {
      live = false;
      stop();
    };
  }, [engine, ready, update]);

  const save = useCallback(
    (drawings: unknown[]) => {
      if (ready) update(() => ({ overlays: sanitiseDrawings(drawings) }));
    },
    [ready, update],
  );

  return { ready, unreadable: !ready && status === 'error', loaded: here?.drawings ?? null, save };
}
