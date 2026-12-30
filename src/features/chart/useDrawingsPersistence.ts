// A stock's drawings, saved per user under `drawings:<SYMBOL>` (design 9.2: they belong to the stock, not to a layout). A fund's are under `drawings:FUND-<code>`.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { keyForCountry } from '../../lib/prefs/schema';
import { usePref } from '../../lib/prefs/usePref';
import { drawingsKey, sameDrawings, sanitiseDrawings } from './drawings';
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
  const country = useCountry();
  const key = keyForCountry(country.id, drawingsKey(symbol));
  const [value, update, status] = usePref(key);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // What was last put on the chart or saved, so a report that changed nothing (a click on a drawing) saves nothing.
  const lastSaved = useRef<{ key: string; drawings: unknown[] } | null>(null);
  const read = status === 'ready' || status === 'saving';
  const here = engine !== null && loaded !== null && loaded.engine === engine && loaded.key === key ? loaded : null;
  const ready = here !== null;

  // The saved drawings go onto the chart once for each chart and stock. Putting them there is silent: it is not a change.
  useEffect(() => {
    if (!engine || !read || here) return;
    const drawings = sanitiseDrawings(value.overlays);
    engine.setDrawings(drawings);
    lastSaved.current = { key, drawings };
    setLoaded({ engine, key, drawings });
  }, [engine, key, read, here, value]);

  // A finished change is saved under the key of the stock it was made on. `live` is false from the moment this stock is
  // left, so a late report from the chart (which by then holds another stock's drawings) is never written anywhere.
  useEffect(() => {
    if (!engine || !ready) return undefined;
    let live = true;
    const stop = engine.onDrawingsChange(() => {
      if (!live) return;
      // The snapshot is taken now: the updater must stay pure, as the controller replays it after a conflict.
      const overlays = sanitiseDrawings(engine.getDrawings());
      if (lastSaved.current?.key === key && sameDrawings(lastSaved.current.drawings, overlays)) return;
      lastSaved.current = { key, drawings: overlays };
      update(() => ({ overlays }));
    });
    return () => {
      live = false;
      stop();
    };
  }, [engine, ready, update, key]);

  const save = useCallback(
    (drawings: unknown[]) => {
      if (!ready) return;
      const overlays = sanitiseDrawings(drawings);
      lastSaved.current = { key, drawings: overlays };
      update(() => ({ overlays }));
    },
    [ready, update, key],
  );

  return { ready, unreadable: !ready && status === 'error', loaded: here?.drawings ?? null, save };
}
