// The chart's layout (section 9.5) as a pure reducer, and the undo history around it. One history for the whole chart:
// a range or a type is a step just as an added indicator is, and so is a finished drawing change (section 9.2).
import { useCallback, useMemo, useReducer } from 'react';
import {
  DEFAULTS,
  type ChartLayout,
  type ChartType,
  type IndicatorConfig,
  type Interval,
  type RangeKey,
  type SavedFormula,
} from '../../lib/prefs/schema';
import { normalizeName } from '../formula/editor';
import { sanitizeCompare } from './compare';
import { sameDrawings } from './drawings';
import { catalogEntry, formulaName, isFormulaKind, newConfig } from './indicators/catalog';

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
  /** A formula, whole: its `kind` is what `registerFormulaIndicator` answered, so the layout holds all that draws it. */
  | { type: 'addFormula'; kind: string; formula: SavedFormula }
  | { type: 'updateIndicator'; id: string; patch: IndicatorPatch }
  | { type: 'removeIndicator'; id: string }
  | { type: 'removeKind'; kind: string }
  /** The ids of the series compared with the stock (`"nifty50"`, a symbol, or `fund:<code>`), in the order they were added. */
  | { type: 'setCompare'; symbols: string[] }
  /** The heights of the panes a drag changed, by the id of the indicator that owns each. */
  | { type: 'setPaneHeights'; heights: Record<string, number> }
  /** Back to the built-in default layout, or to `layout`: the user's saved default, or a named layout being applied. */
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

/** Text that is the same for the same value whatever order its keys were made in. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Whether two layouts are the same chart: every setting, the order of the indicators and the compare list included. */
export function sameLayout(a: ChartLayout, b: ChartLayout): boolean {
  return a === b || stable(a) === stable(b);
}

function matchesKindOrFormula(existingKind: string, targetKind: string): boolean {
  if (isFormulaKind(existingKind) && isFormulaKind(targetKind)) {
    return normalizeName(formulaName(existingKind)).toLowerCase() === normalizeName(formulaName(targetKind)).toLowerCase();
  }
  return existingKind === targetKind;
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
      if (state.indicators.some((i) => i.kind === a.kind)) return state;
      const id = freeId(a.kind, new Set(state.indicators.map((i) => i.id)));
      return { ...state, indicators: [...state.indicators, newConfig(spec, id, a.color)] };
    }
    case 'addFormula': {
      const { formula } = a;
      const existingIndex = state.indicators.findIndex((i) => matchesKindOrFormula(i.kind, a.kind));
      if (existingIndex >= 0) {
        const current = state.indicators[existingIndex];
        const next: IndicatorConfig = {
          ...current,
          kind: a.kind,
          params: [],
          color: formula.color,
          width: formula.width,
          visible: true,
          pane: formula.plotIn,
          formula: { expr: formula.expr, style: formula.style },
        };
        if (stable(current) === stable(next)) return state;
        const indicators = state.indicators.slice();
        indicators[existingIndex] = next;
        return { ...state, indicators };
      }
      const id = freeId('formula', new Set(state.indicators.map((i) => i.id)));
      const config: IndicatorConfig = {
        id,
        kind: a.kind,
        params: [],
        color: formula.color,
        width: formula.width,
        visible: true,
        pane: formula.plotIn,
        formula: { expr: formula.expr, style: formula.style },
      };
      return { ...state, indicators: [...state.indicators, config] };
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
    case 'removeKind': {
      const removed = state.indicators.filter((i) => matchesKindOrFormula(i.kind, a.kind));
      if (removed.length === 0) return state;
      const removedIds = new Set(removed.map((i) => i.id));
      const paneHeights = Object.fromEntries(Object.entries(state.paneHeights).filter(([id]) => !removedIds.has(id)));
      return { ...state, indicators: state.indicators.filter((i) => !removedIds.has(i.id)), paneHeights };
    }
    case 'setCompare': {
      // At most four, with no repeat: a fifth is refused, so the chart never holds more than it can show.
      const next = sanitizeCompare(a.symbols);
      return sameList(next, state.compare) ? state : { ...state, compare: next };
    }
    case 'setPaneHeights': {
      const changed = Object.entries(a.heights).some(([id, height]) => state.paneHeights[id] !== height);
      return changed ? { ...state, paneHeights: { ...state.paneHeights, ...a.heights } } : state;
    }
    case 'reset': {
      // A chart that is already what it would become is not a step.
      const target = a.layout ?? DEFAULTS.layouts.default;
      return sameLayout(state, target) ? state : target;
    }
    default: {
      const unreachable: never = a;
      throw new Error(`Unknown layout action: ${JSON.stringify(unreachable)}`);
    }
  }
}

/** One step back in time: what one kind of change had been before it. Layout and drawing steps share one stack. */
type Step = { kind: 'layout'; layout: ChartLayout } | { kind: 'drawings'; drawings: unknown[] };

interface History {
  /** The oldest step first. */
  past: Step[];
  present: ChartLayout;
  /** The drawings as they are now: finished drawings as plain data (`getDrawings`), never the chart's own objects. */
  drawings: unknown[];
  /** Steps undone, the next one to redo first. */
  future: Step[];
  /** The key of the last change, so a run of changes that share one (typing a number) is a single step. */
  mergeKey: string | null;
}

type HistoryAction =
  | { type: 'do'; action: LayoutAction; mergeKey: string | null }
  /** A drawing change that is finished: one drawn, one let go after a drag, a style, a removal. */
  | { type: 'commitDrawings'; drawings: unknown[] }
  /** The drawings of the stock being shown, as saved. Not a step: it is where the history starts for them. */
  | { type: 'loadDrawings'; drawings: unknown[] }
  /** Another stock is shown: its layout is where its history starts, and nothing of the last stock's is kept. */
  | { type: 'restart'; layout: ChartLayout }
  | { type: 'undo' }
  | { type: 'redo' };

function limited(past: Step[]): Step[] {
  return past.slice(-HISTORY_LIMIT);
}

/** The step that undoes (or redoes) `step`: the same kind of change, holding what is there now. */
function swap(h: History, step: Step): { present: ChartLayout; drawings: unknown[]; opposite: Step } {
  switch (step.kind) {
    case 'layout':
      return { present: step.layout, drawings: h.drawings, opposite: { kind: 'layout', layout: h.present } };
    case 'drawings':
      return { present: h.present, drawings: step.drawings, opposite: { kind: 'drawings', drawings: h.drawings } };
    default: {
      const unreachable: never = step;
      throw new Error(`Unknown history step: ${JSON.stringify(unreachable)}`);
    }
  }
}

function historyReducer(h: History, a: HistoryAction): History {
  switch (a.type) {
    case 'do': {
      const next = layoutReducer(h.present, a.action);
      if (next === h.present) return h;
      if (a.mergeKey !== null && a.mergeKey === h.mergeKey && h.past.length > 0) return { ...h, present: next, future: [] };
      return { ...h, past: limited([...h.past, { kind: 'layout', layout: h.present }]), present: next, future: [], mergeKey: a.mergeKey };
    }
    case 'commitDrawings': {
      if (sameDrawings(a.drawings, h.drawings)) return h;
      return { ...h, past: limited([...h.past, { kind: 'drawings', drawings: h.drawings }]), drawings: a.drawings, future: [], mergeKey: null };
    }
    case 'loadDrawings': {
      const isLayout = (step: Step) => step.kind === 'layout';
      const past = h.past.filter(isLayout);
      const future = h.future.filter(isLayout);
      if (sameDrawings(a.drawings, h.drawings) && past.length === h.past.length && future.length === h.future.length) return h;
      return { ...h, past, future, drawings: a.drawings, mergeKey: null };
    }
    case 'restart':
      return { past: [], present: a.layout, drawings: [], future: [], mergeKey: null };
    case 'undo': {
      const step = h.past[h.past.length - 1];
      if (!step) return h;
      const { present, drawings, opposite } = swap(h, step);
      return { past: h.past.slice(0, -1), present, drawings, future: [opposite, ...h.future], mergeKey: null };
    }
    case 'redo': {
      const [step, ...rest] = h.future;
      if (!step) return h;
      const { present, drawings, opposite } = swap(h, step);
      return { past: limited([...h.past, opposite]), present, drawings, future: rest, mergeKey: null };
    }
    default: {
      const unreachable: never = a;
      throw new Error(`Unknown history action: ${JSON.stringify(unreachable)}`);
    }
  }
}

export interface UndoableLayout {
  layout: ChartLayout;
  /** The finished drawings now. They change by `commitDrawings`, by an undo or a redo, and by `loadDrawings`. */
  drawings: unknown[];
  /** `mergeKey`: changes in a row with the same key are one step, e.g. each keystroke of a number being typed. */
  dispatch: (action: LayoutAction, mergeKey?: string) => void;
  /** Records the drawings after a finished change (a step), unless they are what they were. */
  commitDrawings: (drawings: unknown[]) => void;
  /** Sets the drawings of the stock now shown, without a step, and forgets the steps of the drawings of any other. */
  loadDrawings: (drawings: unknown[]) => void;
  /** Starts the history again from `layout`, with no drawings and no steps: what showing another stock does. */
  restart: (layout: ChartLayout) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * The layout and the drawings with one undo history, the last {@link HISTORY_LIMIT} changes of either kind: an undo
 * takes back the most recent change, whichever it was. The history lives in memory only: it is never saved.
 */
export function useUndoableLayout(initial: ChartLayout): UndoableLayout {
  const [history, send] = useReducer(
    historyReducer,
    initial,
    (layout): History => ({ past: [], present: layout, drawings: [], future: [], mergeKey: null }),
  );
  const dispatch = useCallback((action: LayoutAction, mergeKey?: string) => send({ type: 'do', action, mergeKey: mergeKey ?? null }), []);
  const commitDrawings = useCallback((drawings: unknown[]) => send({ type: 'commitDrawings', drawings }), []);
  const loadDrawings = useCallback((drawings: unknown[]) => send({ type: 'loadDrawings', drawings }), []);
  const restart = useCallback((layout: ChartLayout) => send({ type: 'restart', layout }), []);
  const undo = useCallback(() => send({ type: 'undo' }), []);
  const redo = useCallback(() => send({ type: 'redo' }), []);
  return useMemo(
    () => ({
      layout: history.present,
      drawings: history.drawings,
      dispatch,
      commitDrawings,
      loadDrawings,
      restart,
      undo,
      redo,
      canUndo: history.past.length > 0,
      canRedo: history.future.length > 0,
    }),
    [history, dispatch, commitDrawings, loadDrawings, restart, undo, redo],
  );
}
