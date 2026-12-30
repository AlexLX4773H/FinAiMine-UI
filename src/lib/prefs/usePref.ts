import { createContext, useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import type { PrefStatus, PrefsController, SaveFailure, Updater } from './controller';
import { defaultFor, keyForCountry, type CountryPrefKey, type StateKey, type StateValue, type UsPrefsState } from './schema';

export type { PrefStatus, SaveFailure, SaveFailureKind, Updater } from './controller';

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

const NO_FAILURES: readonly SaveFailure[] = [];
const noFailures = () => NO_FAILURES;

/** Every save that has not landed (one per key), for the shell's notice. The same array until it changes. */
export function useSaveFailures(): readonly SaveFailure[] {
  const controller = useContext(PrefsContext);
  const subscribe = useCallback(
    (listener: () => void) => (controller ? controller.subscribeFailures(listener) : noSubscription()),
    [controller],
  );
  return useSyncExternalStore(subscribe, controller ? controller.failures : noFailures);
}

/** What the notice does about a failed save: send what is waiting again, or stop reporting one that cannot be sent. */
export function usePrefsRecovery(): { retry: () => void; dismiss: (key: StateKey) => void } {
  const controller = useContext(PrefsContext);
  return useMemo(
    () => ({
      retry: () => controller?.retry(),
      dismiss: (key: StateKey) => controller?.dismiss(key),
    }),
    [controller],
  );
}

/**
 * Saves one key now (not after the pause) and resolves true once everything waiting for it has landed, false when it did
 * not. For an action the user asked to be saved, which confirms only after it is.
 */
export function usePrefSave(key: StateKey): () => Promise<boolean> {
  const controller = useContext(PrefsContext);
  return useCallback(() => (controller ? controller.save(key) : Promise.resolve(false)), [controller, key]);
}

export type CountryPrefValue<K extends CountryPrefKey> = K extends 'prefs' ? UsPrefsState : StateValue<K>;

/** Returns `us:<key>` on the US screen and `<key>` on the India screen. */
export function useCountryPrefKey<K extends CountryPrefKey>(key: K): K | `us:${K}` {
  const country = useCountry();
  return keyForCountry(country.id, key);
}

/**
 * Like `usePref`, but reads and writes `us:<key>` on the US screen. For `'prefs'`, callers only access `recent` and
 * `screenerColumns` (spreading `...prev` in updaters keeps India's shared fields untouched).
 */
export function useCountryPref<K extends CountryPrefKey>(
  key: K,
): [CountryPrefValue<K>, (fn: (prev: CountryPrefValue<K>) => CountryPrefValue<K>) => void, PrefStatus, boolean] {
  const resolved = useCountryPrefKey(key);
  return usePref(resolved) as unknown as [
    CountryPrefValue<K>,
    (fn: (prev: CountryPrefValue<K>) => CountryPrefValue<K>) => void,
    PrefStatus,
    boolean,
  ];
}

/** Like `usePrefSave`, but saves the active country's key. */
export function useCountryPrefSave<K extends CountryPrefKey>(key: K): () => Promise<boolean> {
  const resolved = useCountryPrefKey(key);
  return usePrefSave(resolved);
}
