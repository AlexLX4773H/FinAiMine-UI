import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import type { PrefStatus, PrefsController, Updater } from './controller';
import { defaultFor, type StateKey, type StateValue } from './schema';

export type { PrefStatus, Updater } from './controller';

/** Null until the signed-in user is known (and, in server mode, until local state has moved to the server). */
export const PrefsContext = createContext<PrefsController | null>(null);

const noSubscription = () => () => {};

/**
 * One saved key for the signed-in user. Returns the value (the defaults until loaded or when nothing is saved), an
 * `update` that applies the change at once and saves it after a pause (500 ms, or 1 s for `layouts` and a stock's drawings), and a status. `update` takes a function
 * of the previous value, so a change made against a stale copy can be re-applied on top of a newer one: keep it pure.
 * Never throws; a failed save shows as status "error" and keeps the value. The fourth item is true while the first read has
 * failed (the value is then the defaults, not what is saved): status "error" alone cannot say that, a failed save gives it too.
 */
export function usePref<K extends StateKey>(key: K): [StateValue<K>, (fn: Updater<K>) => void, PrefStatus, boolean] {
  const controller = useContext(PrefsContext);

  const subscribe = useCallback(
    (listener: () => void) => (controller ? controller.subscribe(key, listener) : noSubscription()),
    [controller, key],
  );
  const waiting = useMemo(() => ({ value: defaultFor(key), status: 'loading' as const, readFailed: false }), [key]);
  const getSnapshot = useCallback(() => (controller ? controller.snapshot(key) : waiting), [controller, key, waiting]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);

  // Before the user is known there is nowhere to save to, so an update has no effect.
  const update = useCallback((fn: Updater<K>) => controller?.update(key, fn), [controller, key]);

  return [snapshot.value, update, snapshot.status, snapshot.readFailed];
}

/**
 * Sends every saved change that is still waiting for its pause (500 ms, or 1 s for `layouts` and a stock's drawings), and resolves once the requests have finished.
 * Await it before leaving the page on purpose, e.g. before sign-out.
 */
export function usePrefsFlush(): () => Promise<void> {
  const controller = useContext(PrefsContext);
  return useCallback(() => (controller ? controller.flushAll() : Promise.resolve()), [controller]);
}
