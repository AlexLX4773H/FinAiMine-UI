import { ConflictError } from '../../data/errors';
import { defaultFor, type StateKey, type StateValue } from './schema';
import type { PrefsStore } from './store';

export type PrefStatus = 'loading' | 'ready' | 'saving' | 'error';
export type Updater<K extends StateKey> = (prev: StateValue<K>) => StateValue<K>;
export interface PrefSnapshot<K extends StateKey> {
  value: StateValue<K>;
  status: PrefStatus;
}

export const DEBOUNCE_MS = 500;

type AnyUpdater = (prev: unknown) => unknown;

interface Entry {
  /** The last value the store confirmed at `version`, or the defaults when nothing is saved. */
  base: unknown;
  version: number;
  /** Every update since `base` was confirmed, oldest first. They are re-applied, in order, after a conflict. */
  pending: AnyUpdater[];
  /** `pending` applied on top of `base`: the optimistic value the UI shows. */
  current: unknown;
  snapshot: PrefSnapshot<StateKey>;
  listeners: Set<() => void>;
  timer: ReturnType<typeof setTimeout> | null;
  started: boolean;
  /** A get or put is in flight. */
  busy: boolean;
  /** The debounce fired while busy; save again as soon as the request ends. */
  flushAfter: boolean;
}

export interface PrefsController {
  subscribe(key: StateKey, listener: () => void): () => void;
  snapshot<K extends StateKey>(key: K): PrefSnapshot<K>;
  update<K extends StateKey>(key: K, fn: Updater<K>): void;
  /** Sends whatever is waiting for the debounce now (the page is going away). */
  flushAll(): void;
  /** Cancels waiting saves. Called when the signed-in user changes, so nothing is sent as the wrong user. */
  dispose(): void;
}

const apply = (value: unknown, fn: AnyUpdater) => fn(value);

/**
 * One shared copy of each saved key, so every `usePref` on the same key sees the same value. Updates apply at once,
 * and a burst of them becomes one put. Nothing here throws: a failed save sets status "error" and keeps the value.
 */
export function createPrefsController(store: PrefsStore, debounceMs = DEBOUNCE_MS): PrefsController {
  const entries = new Map<StateKey, Entry>();

  function entryFor(key: StateKey): Entry {
    let entry = entries.get(key);
    if (!entry) {
      const initial = defaultFor(key);
      entry = {
        base: initial,
        version: 0,
        pending: [],
        current: initial,
        snapshot: { value: initial, status: 'loading' },
        listeners: new Set(),
        timer: null,
        started: false,
        busy: false,
        flushAfter: false,
      };
      entries.set(key, entry);
    }
    return entry;
  }

  /** Publishes the new state, but only if the value or the status really changed. */
  function emit(entry: Entry, status: PrefStatus): void {
    if (entry.snapshot.status === status && Object.is(entry.snapshot.value, entry.current)) return;
    entry.snapshot = { value: entry.current as StateValue<StateKey>, status };
    entry.listeners.forEach((listener) => listener());
  }

  /** A stored null, or version 0, means nothing is saved. */
  const stored = (key: StateKey, value: unknown, version: number) => (value === null || version === 0 ? defaultFor(key) : value);

  function schedule(key: StateKey, entry: Entry): void {
    if (entry.timer !== null) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      if (entry.busy) entry.flushAfter = true;
      else void flush(key, entry);
    }, debounceMs);
  }

  function finish(key: StateKey, entry: Entry): void {
    entry.busy = false;
    if (entry.flushAfter && entry.pending.length > 0) {
      entry.flushAfter = false;
      void flush(key, entry);
    }
  }

  async function load(key: StateKey, entry: Entry): Promise<void> {
    entry.busy = true;
    try {
      const result = await store.get(key);
      entry.base = stored(key, result.value, result.version);
      entry.version = result.version;
      entry.current = entry.pending.reduce(apply, entry.base);
      emit(entry, entry.pending.length > 0 ? 'saving' : 'ready');
    } catch {
      // Defaults stay; the next update puts at version 0 and a 409 brings in whatever the store holds.
      emit(entry, 'error');
    }
    finish(key, entry);
  }

  /** Puts the optimistic value. On a 409, re-applies every pending update on the stored value and puts once more. */
  async function save(key: StateKey, entry: Entry): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const sent = entry.pending.length;
      const value = entry.current;
      try {
        const version = await store.put(key, value as StateValue<StateKey>, entry.version);
        entry.base = value;
        entry.version = version;
        entry.pending = entry.pending.slice(sent);
        emit(entry, entry.pending.length > 0 ? 'saving' : 'ready');
        return;
      } catch (error) {
        if (!(error instanceof ConflictError)) {
          emit(entry, 'error'); // the value stays; the next update retries with everything pending
          return;
        }
        entry.base = stored(key, error.value, error.version);
        entry.version = error.version;
        if (attempt === 1) {
          // Lost twice in a row: take the stored value and give up on what was sent.
          // Updates made while this put was in flight were never tried, so they stay.
          entry.pending = entry.pending.slice(sent);
          entry.current = entry.pending.reduce(apply, entry.base);
          emit(entry, 'error');
          return;
        }
        entry.current = entry.pending.reduce(apply, entry.base);
        emit(entry, 'saving');
      }
    }
  }

  async function flush(key: StateKey, entry: Entry): Promise<void> {
    if (entry.busy || entry.pending.length === 0) return;
    entry.busy = true;
    emit(entry, 'saving');
    try {
      await save(key, entry);
    } finally {
      finish(key, entry);
    }
  }

  function start(key: StateKey, entry: Entry): void {
    if (entry.started) return;
    entry.started = true;
    void load(key, entry);
  }

  return {
    subscribe(key, listener) {
      const entry = entryFor(key);
      entry.listeners.add(listener);
      start(key, entry);
      return () => {
        entry.listeners.delete(listener);
      };
    },

    snapshot<K extends StateKey>(key: K) {
      return entryFor(key).snapshot as PrefSnapshot<K>;
    },

    update<K extends StateKey>(key: K, fn: Updater<K>) {
      const entry = entryFor(key);
      start(key, entry);
      const updater = fn as AnyUpdater;
      entry.pending.push(updater);
      entry.current = updater(entry.current);
      emit(entry, entry.snapshot.status === 'loading' ? 'loading' : 'saving');
      schedule(key, entry);
    },

    flushAll() {
      for (const [key, entry] of entries) {
        if (entry.timer === null) continue;
        clearTimeout(entry.timer);
        entry.timer = null;
        if (entry.busy) entry.flushAfter = true;
        else void flush(key, entry);
      }
    },

    dispose() {
      for (const entry of entries.values()) {
        if (entry.timer !== null) clearTimeout(entry.timer);
        entry.timer = null;
      }
    },
  };
}
