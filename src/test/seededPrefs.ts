// Saved layouts that are already read, for the tests of the chart workspace: the page waits for them before it mounts the
// chart, so these start out ready. A change applies at once, as the real controller's does (the saving pause is tested with
// the real controller, in `layouts.test.ts`).
import type { CountryId } from '../app/country/country';
import type { PrefSnapshot, PrefsController, Updater } from '../lib/prefs/controller';
import { defaultFor, keyForCountry, type ChartLayout, type LayoutsState, type StateKey, type StateValue } from '../lib/prefs/schema';

export interface SeededPrefs {
  controller: PrefsController;
  /** What the stock was given to start from, or `undefined` when it has no layout of its own. */
  seed: ChartLayout | undefined;
  /** The layout saved for the stock now, or `undefined` when it has none of its own. */
  own: () => ChartLayout | undefined;
  layouts: () => LayoutsState;
}

/**
 * `initial` is saved for the stock exactly as given, partial or not: completing it is the hook's job (a stored layout may
 * lack fields), and a helper that completed it here would hide a hook that does not.
 */
export function seededPrefs(initial?: Partial<ChartLayout>, symbol = 'RELIANCE', country: CountryId = 'in'): SeededPrefs {
  const key = keyForCountry(country, 'layouts');
  const seed = initial as ChartLayout | undefined;
  const values = new Map<StateKey, unknown>([[key, { ...defaultFor(key), perSymbol: seed ? { [symbol]: seed } : {} }]]);
  const snapshots = new Map<StateKey, PrefSnapshot<StateKey>>();
  const listeners = new Map<StateKey, Set<() => void>>();

  const read = (k: StateKey) => (values.has(k) ? values.get(k) : defaultFor(k));
  const snapshot = <K extends StateKey>(k: K): PrefSnapshot<K> => {
    const value = read(k) as StateValue<K>;
    const known = snapshots.get(k);
    if (known && Object.is(known.value, value)) return known as PrefSnapshot<K>;
    const next = { value, status: 'ready' as const, readFailed: false } as PrefSnapshot<StateKey>;
    snapshots.set(k, next);
    return next as PrefSnapshot<K>;
  };

  const controller: PrefsController = {
    subscribe(k, listener) {
      const set = listeners.get(k) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(k, set);
      return () => set.delete(listener);
    },
    snapshot,
    update<K extends StateKey>(k: K, fn: Updater<K>) {
      values.set(k, fn(read(k) as StateValue<K>));
      listeners.get(k)?.forEach((listener) => listener());
    },
    failures: () => [],
    subscribeFailures: () => () => undefined,
    retry: () => undefined,
    dismiss: () => undefined,
    save: () => Promise.resolve(true),
    flushAll: () => Promise.resolve(),
    resume: () => undefined,
    setUsSaving: () => undefined,
    dispose: () => undefined,
  };

  const layouts = () => read(key) as LayoutsState;
  return { controller, seed, own: () => layouts().perSymbol[symbol], layouts };
}
