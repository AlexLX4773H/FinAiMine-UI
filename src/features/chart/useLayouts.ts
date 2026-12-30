// Chart layouts (design 9.5): the default, a stock's own, and the named ones. All of them live in the one `layouts` pref;
// this hook is the chart's way in and out of it. The saving pause (1 s) is the pref's own, so it is not repeated here.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { defaultFor, keyForCountry, type ChartLayout, type LayoutsState } from '../../lib/prefs/schema';
import { usePref, usePrefSave } from '../../lib/prefs/usePref';
import { sameLayout, useUndoableLayout, type UndoableLayout } from './layoutReducer';
import { normaliseLayouts } from './normaliseLayouts';

export type NamedLayout = LayoutsState['named'][number];

/** A name that was taken or refused says why, in words the menu shows next to the field. */
export type NameResult = { ok: true } | { ok: false; error: string };

export const MAX_NAME_LENGTH = 40;
export const NAME_REQUIRED = 'Give the layout a name.';
export const NAME_TOO_LONG = `Use ${MAX_NAME_LENGTH} characters or fewer.`;
export const NAME_GONE = 'That layout is no longer saved.';
/** Said beside the chart, and as the reason a save was refused, when the saved layouts could not be read. */
export const LAYOUTS_UNREADABLE = "Couldn't load your saved charts. Changes won't be kept until they load.";
export const nameTaken = (name: string) => `A layout called “${name}” already exists.`;

export interface Layouts extends Pick<
  UndoableLayout,
  'layout' | 'dispatch' | 'drawings' | 'commitDrawings' | 'loadDrawings' | 'undo' | 'redo' | 'canUndo' | 'canRedo'
> {
  /** The named layouts, in the order they were saved. */
  named: readonly NamedLayout[];
  /**
   * The saved layouts could not be read, so the chart shows the built-in default and nothing is saved: a layout written now
   * would replace the one that is really there. Changes made meanwhile are not kept; a later read that works replaces them.
   */
  unreadable: boolean;
  /** The named layout the chart is exactly as, if any. */
  activeNamed: string | null;
  /** The chart is as the saved default. */
  isDefault: boolean;
  /** Resetting would change something: the stock has a layout of its own, or the chart differs from the default. */
  canReset: boolean;
  /**
   * What the chart shows now becomes the layout of every stock that has none of its own. It is saved at once, and the
   * answer is whether it landed: the caller confirms only when it did.
   */
  saveAsDefault: () => Promise<boolean>;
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

// The updaters below are replayed on a newer value after a conflict, so they read nothing but their argument. That value
// is what is stored, which may be incomplete, so each makes it whole first: what they write back is always whole.
const setOwn = (symbol: string, layout: ChartLayout, builtIn: ChartLayout) => (prev: LayoutsState): LayoutsState => {
  const whole = normaliseLayouts(prev, builtIn);
  return { ...whole, perSymbol: { ...whole.perSymbol, [symbol]: layout } };
};

const dropOwn = (symbol: string, builtIn: ChartLayout) => (prev: LayoutsState): LayoutsState => {
  const whole = normaliseLayouts(prev, builtIn);
  if (!(symbol in whole.perSymbol)) return prev;
  const { [symbol]: _gone, ...perSymbol } = whole.perSymbol;
  return { ...whole, perSymbol };
};

/**
 * The layout of the chart for `symbol`, with the undo history around it, and the actions of the Layout menu.
 *
 * - A stock with a layout of its own starts from it; any other from the saved default (the built-in one until one is saved).
 * - A change the user makes is saved as the stock's own layout, after the pref's pause. It is written under the stock it
 *   was made on, so moving to another stock or country before the pause is up still saves it there.
 * - Showing another stock or country loads that chart's layout and starts its undo history afresh.
 * - A fund passes its own key (`fundLayoutKey`) and its own `base`: it never starts from, or resets to, the stock default.
 *
 * Drawings belong to the stock and are saved elsewhere (design 9.2); no action here reads or changes them.
 */
export function useLayouts(symbol: string, base?: ChartLayout): Layouts {
  const country = useCountry();
  const key = keyForCountry(country.id, 'layouts');
  const [stored, update, , unreadable] = usePref(key);
  const saveNow = usePrefSave(key);
  const builtIn = defaultFor(key).default;
  // Whatever was saved is made whole before anything reads it.
  const layouts = useMemo(() => normaliseLayouts(stored, builtIn), [stored, builtIn]);
  const defaultLayout = base ?? layouts.default;
  const start = layouts.perSymbol[symbol] ?? defaultLayout;
  const history = useUndoableLayout(start);
  const { layout, dispatch, restart } = history;

  // Another stock or country: its layout, and no undo steps. Set while rendering, so no render ever shows one chart's layout under another's.
  const identity = `${key}:${symbol}`;
  const [shown, setShown] = useState(identity);
  if (shown !== identity) {
    setShown(identity);
    restart(start);
  }

  // The layouts that could not be read have been read: they replace the chart that was made without them, and it was
  // not a change of the user's, so it is not saved.
  const [wasUnreadable, setWasUnreadable] = useState(unreadable);
  const seen = useRef({ identity, layout: history.layout });
  if (wasUnreadable !== unreadable) {
    setWasUnreadable(unreadable);
    if (wasUnreadable) {
      restart(start);
      seen.current = { identity, layout: start };
    }
  }

  // Layouts that came from a reset: the stock follows the default again instead of saving a copy of it.
  const followsDefault = useRef(new WeakSet<ChartLayout>());
  const latest = useRef({ layouts, layout, symbol, unreadable, defaultLayout, builtIn });
  latest.current = { layouts, layout, symbol, unreadable, defaultLayout, builtIn };

  // The layout a stock opens with is not a change; every other one is saved under the stock and country it belongs to.
  useEffect(() => {
    const before = seen.current;
    seen.current = { identity, layout };
    if (before.identity !== identity || before.layout === layout || latest.current.unreadable) return;
    const { defaultLayout: now, builtIn: nowBuiltIn } = latest.current;
    if (followsDefault.current.has(layout) && sameLayout(layout, now)) update(dropOwn(symbol, nowBuiltIn));
    else update(setOwn(symbol, layout, nowBuiltIn));
  }, [identity, symbol, layout, update]);

  const saveAsDefault = useCallback(async () => {
    const { layout: now, unreadable: blocked, builtIn: nowBuiltIn } = latest.current;
    // A fund has no default to save: the stock default is not its to change.
    if (blocked || base) return false;
    update((prev) => ({ ...normaliseLayouts(prev, nowBuiltIn), default: now }));
    return saveNow();
  }, [update, saveNow, base]);

  const saveNamed = useCallback(
    (raw: string): NameResult => {
      const name = raw.trim();
      const { layouts: now, layout: current, unreadable: blocked, builtIn: nowBuiltIn } = latest.current;
      if (blocked) return { ok: false, error: LAYOUTS_UNREADABLE };
      const problem = nameProblem(name, now.named, null);
      if (problem !== null) return { ok: false, error: problem };
      // The value the update meets can be newer than the one on screen (another tab saved first): it has the last word.
      let taken = false;
      update((prev) => {
        const whole = normaliseLayouts(prev, nowBuiltIn);
        taken = whole.named.some((n) => sameName(n.name, name));
        return taken ? prev : { ...whole, named: [...whole.named, { name, layout: current }] };
      });
      return taken ? { ok: false, error: nameTaken(name) } : { ok: true };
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
      const nowBuiltIn = latest.current.builtIn;
      if (latest.current.unreadable) return { ok: false, error: LAYOUTS_UNREADABLE };
      if (!named.some((n) => n.name === from)) return { ok: false, error: NAME_GONE };
      const problem = nameProblem(name, named, from);
      if (problem !== null) return { ok: false, error: problem };
      let refusal: string | null = null;
      update((prev) => {
        const whole = normaliseLayouts(prev, nowBuiltIn);
        refusal = nameProblem(name, whole.named, from);
        if (refusal === null && !whole.named.some((n) => n.name === from)) refusal = NAME_GONE;
        return refusal === null ? { ...whole, named: whole.named.map((n) => (n.name === from ? { ...n, name } : n)) } : prev;
      });
      return refusal === null ? { ok: true } : { ok: false, error: refusal };
    },
    [update],
  );

  const deleteNamed = useCallback(
    (name: string) => {
      const nowBuiltIn = latest.current.builtIn;
      if (latest.current.unreadable) return;
      update((prev) => {
        const whole = normaliseLayouts(prev, nowBuiltIn);
        return { ...whole, named: whole.named.filter((n) => n.name !== name) };
      });
    },
    [update],
  );

  const resetChart = useCallback(() => {
    const { defaultLayout: target, layout: current, symbol: at, unreadable: blocked, builtIn: nowBuiltIn } = latest.current;
    followsDefault.current.add(target);
    // Already what it would become: the chart does not change, so there is no step and nothing else would drop the layout.
    if (!sameLayout(current, target)) dispatch({ type: 'reset', layout: target });
    else if (!blocked) update(dropOwn(at, nowBuiltIn));
  }, [update, dispatch]);

  const activeNamed = layouts.named.find((n) => sameLayout(n.layout, layout))?.name ?? null;
  const isDefault = sameLayout(layout, defaultLayout);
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
      unreadable,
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
      unreadable,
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
