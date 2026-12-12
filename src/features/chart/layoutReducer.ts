// The chart's layout (section 9.5) as a pure reducer, and the undo history around it. One history for the whole layout:
// a range or a type is a step just as an added indicator is, and the drawing task will put drawings into the same stack.
import { useCallback, useMemo, useReducer } from 'react';
import { DEFAULTS, type ChartLayout, type ChartType, type IndicatorConfig, type Interval, type RangeKey } from '../../lib/prefs/schema';
import { catalogEntry, newConfig } from './indicators/catalog';

/** How many steps back the user can go. */
export const HISTORY_LIMIT = 50;

/** What an indicator's settings can change. Its kind and pane are what it is. */
export type IndicatorPatch = Partial<Pick<IndicatorConfig, 'params' | 'color' | 'width' | 'visible'>>;

export type LayoutAction =
  | { type: 'setType'; value: ChartType }
  | { type: 'setRange'; value: RangeKey }
  | { type: 'setInterval'; value: Interval }
  /** `color` is chosen by the caller (it comes from the design tokens, which a reducer does not read): `colorForNew`. */
  | { type: 'addIndicator'; kind: string; color: string | null }
  | { type: 'updateIndicator'; id: string; patch: IndicatorPatch }
  | { type: 'removeIndicator'; id: string }
  | { type: 'setCompare'; symbols: string[] }
  /** The heights of the panes a drag changed, by the id of the indicator that owns each. */
  | { type: 'setPaneHeights'; heights: Record<string, number> }
  /** Back to the default layout, or to `layout` when the user has saved one of their own. */
  | { type: 'reset'; layout?: ChartLayout };

/** The first id for a kind that no indicator has: `sma`, then `sma_2`, `sma_3`. */
function freeId(kind: string, taken: ReadonlySet<string>): string {
  if (!taken.has(kind)) return kind;
  let n = 2;
  while (taken.has(`${kind}_${n}`)) n += 1;
  return `${kind}_${n}`;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Returns the very same layout when an action changes nothing, so the history never records an empty step. */
export function layoutReducer(state: ChartLayout, a: LayoutAction): ChartLayout {
  switch (a.type) {
    case 'setType':
      return a.value === state.type ? state : { ...state, type: a.value };
    case 'setRange':
      return a.value === state.range ? state : { ...state, range: a.value };
    case 'setInterval':
      return a.value === state.interval ? state : { ...state, interval: a.value };
    case 'addIndicator': {
      const spec = catalogEntry(a.kind);
      if (!spec) return state;
      const id = freeId(a.kind, new Set(state.indicators.map((i) => i.id)));
      return { ...state, indicators: [...state.indicators, newConfig(spec, id, a.color)] };
    }
    case 'updateIndicator': {
      const current = state.indicators.find((i) => i.id === a.id);
      if (!current) return state;
      const next: IndicatorConfig = { ...current, ...a.patch };
      const unchanged =
        next.color === current.color &&
        next.width === current.width &&
        next.visible === current.visible &&
        sameList(next.params.map(String), current.params.map(String));
      if (unchanged) return state;
      return { ...state, indicators: state.indicators.map((i) => (i.id === a.id ? next : i)) };
    }
    case 'removeIndicator': {
      if (!state.indicators.some((i) => i.id === a.id)) return state;
      // Its pane goes with it, and so does the height it was given.
      const { [a.id]: _gone, ...paneHeights } = state.paneHeights;
      return { ...state, indicators: state.indicators.filter((i) => i.id !== a.id), paneHeights };
    }
    case 'setCompare':
      return sameList(a.symbols, state.compare) ? state : { ...state, compare: a.symbols.slice() };
    case 'setPaneHeights': {
      const changed = Object.entries(a.heights).some(([id, height]) => state.paneHeights[id] !== height);
      return changed ? { ...state, paneHeights: { ...state.paneHeights, ...a.heights } } : state;
    }
    case 'reset':
      return a.layout ?? DEFAULTS.layouts.default;
    default: {
      const unreachable: never = a;
      throw new Error(`Unknown layout action: ${JSON.stringify(unreachable)}`);
    }
  }
}

interface History {
  past: ChartLayout[];
  present: ChartLayout;
  future: ChartLayout[];
  /** The key of the last change, so a run of changes that share one (typing a number) is a single step. */
  mergeKey: string | null;
}

type HistoryAction = { type: 'do'; action: LayoutAction; mergeKey: string | null } | { type: 'undo' } | { type: 'redo' };

function historyReducer(h: History, a: HistoryAction): History {
  switch (a.type) {
    case 'do': {
      const next = layoutReducer(h.present, a.action);
      if (next === h.present) return h;
      if (a.mergeKey !== null && a.mergeKey === h.mergeKey && h.past.length > 0) return { ...h, present: next, future: [] };
      return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [], mergeKey: a.mergeKey };
    }
    case 'undo': {
      const previous = h.past[h.past.length - 1];
      if (!previous) return h;
      return { past: h.past.slice(0, -1), present: previous, future: [h.present, ...h.future], mergeKey: null };
    }
    case 'redo': {
      const [next, ...rest] = h.future;
      if (!next) return h;
      return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: rest, mergeKey: null };
    }
    default: {
      const unreachable: never = a;
      throw new Error(`Unknown history action: ${JSON.stringify(unreachable)}`);
    }
  }
}

export interface UndoableLayout {
  layout: ChartLayout;
  /** `mergeKey`: changes in a row with the same key are one step, e.g. each keystroke of a number being typed. */
  dispatch: (action: LayoutAction, mergeKey?: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/** The layout with its undo history. The history lives in memory only: it is never saved. */
export function useUndoableLayout(initial: ChartLayout): UndoableLayout {
  const [history, send] = useReducer(historyReducer, initial, (layout): History => ({ past: [], present: layout, future: [], mergeKey: null }));
  const dispatch = useCallback((action: LayoutAction, mergeKey?: string) => send({ type: 'do', action, mergeKey: mergeKey ?? null }), []);
  const undo = useCallback(() => send({ type: 'undo' }), []);
  const redo = useCallback(() => send({ type: 'redo' }), []);
  return useMemo(
    () => ({
      layout: history.present,
      dispatch,
      undo,
      redo,
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
    }),
    [history, dispatch, undo, redo],
  );
}
