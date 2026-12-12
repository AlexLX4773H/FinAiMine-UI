// Chart layouts (design 9.5): the default, a stock's own, and the named ones. All of them live in the one `layouts` pref;
// this hook is the chart's way in and out of it. The saving pause (1 s) is the pref's own, so it is not repeated here.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChartLayout, LayoutsState } from '../../lib/prefs/schema';
import { usePref } from '../../lib/prefs/usePref';
import { sameLayout, useUndoableLayout, type UndoableLayout } from './layoutReducer';

export type NamedLayout = LayoutsState['named'][number];

/** A name that was taken or refused says why, in words the menu shows next to the field. */
export type NameResult = { ok: true } | { ok: false; error: string };

export const MAX_NAME_LENGTH = 40;
export const NAME_REQUIRED = 'Give the layout a name.';
export const NAME_TOO_LONG = `Use ${MAX_NAME_LENGTH} characters or fewer.`;
export const NAME_GONE = 'That layout is no longer saved.';
export const nameTaken = (name: string) => `A layout called “${name}” already exists.`;

export interface Layouts extends Pick<
  UndoableLayout,
  'layout' | 'dispatch' | 'drawings' | 'commitDrawings' | 'loadDrawings' | 'undo' | 'redo' | 'canUndo' | 'canRedo'
> {
  /** The named layouts, in the order they were saved. */
  named: readonly NamedLayout[];
  /** The named layout the chart is exactly as, if any. */
  activeNamed: string | null;
  /** The chart is as the saved default. */
  isDefault: boolean;
  /** Resetting would change something: the stock has a layout of its own, or the chart differs from the default. */
  canReset: boolean;
  /** What the chart shows now becomes the layout of every stock that has none of its own. */
  saveAsDefault: () => void;
  saveNamed: (name: string) => NameResult;
  /** One step in the undo history. Drawings are not touched. */
  applyNamed: (name: string) => void;
  renameNamed: (from: string, to: string) => NameResult;
  deleteNamed: (name: string) => void;
  /** Discards this stock's own layout: the chart goes back to the default, as one undo step. Drawings are not touched. */
  resetChart: () => void;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Why `name` cannot be used, or null. `renaming` is the layout being renamed: it may keep its own name in another case. */
function nameProblem(name: string, named: readonly NamedLayout[], renaming: string | null): string | null {
  if (name === '') return NAME_REQUIRED;
  if (name.length > MAX_NAME_LENGTH) return NAME_TOO_LONG;
  return named.some((n) => n.name !== renaming && sameName(n.name, name)) ? nameTaken(name) : null;
}

// The updaters below are replayed on a newer value after a conflict, so they read nothing but their argument.
const setOwn = (symbol: string, layout: ChartLayout) => (prev: LayoutsState): LayoutsState => ({
  ...prev,
  perSymbol: { ...prev.perSymbol, [symbol]: layout },
});

const dropOwn = (symbol: string) => (prev: LayoutsState): LayoutsState => {
  if (!(symbol in prev.perSymbol)) return prev;
  const { [symbol]: _gone, ...perSymbol } = prev.perSymbol;
  return { ...prev, perSymbol };
};

/**
 * The layout of the chart for `symbol`, with the undo history around it, and the actions of the Layout menu.
 *
 * - A stock with a layout of its own starts from it; any other from the saved default (the built-in one until one is saved).
 * - A change the user makes is saved as the stock's own layout, after the pref's pause. It is written under the stock it
 *   was made on, so moving to another stock before the pause is up still saves it there.
 * - Showing another stock loads that stock's layout and starts its undo history afresh.
 *
 * Drawings belong to the stock and are saved elsewhere (design 9.2); no action here reads or changes them.
 */
export function useLayouts(symbol: string): Layouts {
  const [layouts, update] = usePref('layouts');
  const start = layouts.perSymbol[symbol] ?? layouts.default;
  const history = useUndoableLayout(start);
  const { layout, dispatch, restart } = history;

  // Another stock: its layout, and no undo steps. Set while rendering, so no render ever shows one stock's layout under another's name.
  const [shown, setShown] = useState(symbol);
  if (shown !== symbol) {
    setShown(symbol);
    restart(start);
  }

  // Layouts that came from a reset: the stock follows the default again instead of saving a copy of it.
  const followsDefault = useRef(new WeakSet<ChartLayout>());
  const latest = useRef({ layouts, layout, symbol });
  latest.current = { layouts, layout, symbol };

  // The layout a stock opens with is not a change; every other one is saved under the stock it belongs to.
  const seen = useRef({ symbol, layout });
  useEffect(() => {
    const before = seen.current;
    seen.current = { symbol, layout };
    if (before.symbol !== symbol || before.layout === layout) return;
    const { layouts: now } = latest.current;
    if (followsDefault.current.has(layout) && sameLayout(layout, now.default)) update(dropOwn(symbol));
    else update(setOwn(symbol, layout));
  }, [symbol, layout, update]);

  const saveAsDefault = useCallback(() => {
    const { layout: now } = latest.current;
    update((prev) => ({ ...prev, default: now }));
  }, [update]);

  const saveNamed = useCallback(
    (raw: string): NameResult => {
      const name = raw.trim();
      const { layouts: now, layout: current } = latest.current;
      const problem = nameProblem(name, now.named, null);
      if (problem !== null) return { ok: false, error: problem };
      update((prev) =>
        prev.named.some((n) => sameName(n.name, name)) ? prev : { ...prev, named: [...prev.named, { name, layout: current }] },
      );
      return { ok: true };
    },
    [update],
  );

  const applyNamed = useCallback(
    (name: string) => {
      const found = latest.current.layouts.named.find((n) => n.name === name);
      if (found) dispatch({ type: 'reset', layout: found.layout });
    },
    [dispatch],
  );

  const renameNamed = useCallback(
    (from: string, raw: string): NameResult => {
      const name = raw.trim();
      const { named } = latest.current.layouts;
      if (!named.some((n) => n.name === from)) return { ok: false, error: NAME_GONE };
      const problem = nameProblem(name, named, from);
      if (problem !== null) return { ok: false, error: problem };
      update((prev) => ({ ...prev, named: prev.named.map((n) => (n.name === from ? { ...n, name } : n)) }));
      return { ok: true };
    },
    [update],
  );

  const deleteNamed = useCallback(
    (name: string) => update((prev) => ({ ...prev, named: prev.named.filter((n) => n.name !== name) })),
    [update],
  );

  const resetChart = useCallback(() => {
    const { layouts: now, layout: current, symbol: at } = latest.current;
    const target = now.default;
    followsDefault.current.add(target);
    // Already what it would become: the chart does not change, so there is no step and nothing else would drop the layout.
    if (sameLayout(current, target)) update(dropOwn(at));
    else dispatch({ type: 'reset', layout: target });
  }, [update, dispatch]);

  const activeNamed = layouts.named.find((n) => sameLayout(n.layout, layout))?.name ?? null;
  const isDefault = sameLayout(layout, layouts.default);
  const canReset = layouts.perSymbol[symbol] !== undefined || !isDefault;

  const { drawings, commitDrawings, loadDrawings, undo, redo, canUndo, canRedo } = history;
  return useMemo(
    () => ({
      layout,
      dispatch,
      drawings,
      commitDrawings,
      loadDrawings,
      undo,
      redo,
      canUndo,
      canRedo,
      named: layouts.named,
      activeNamed,
      isDefault,
      canReset,
      saveAsDefault,
      saveNamed,
      applyNamed,
      renameNamed,
      deleteNamed,
      resetChart,
    }),
    [
      layout,
      dispatch,
      drawings,
      commitDrawings,
      loadDrawings,
      undo,
      redo,
      canUndo,
      canRedo,
      layouts.named,
      activeNamed,
      isDefault,
      canReset,
      saveAsDefault,
      saveNamed,
      applyNamed,
      renameNamed,
      deleteNamed,
      resetChart,
    ],
  );
}
