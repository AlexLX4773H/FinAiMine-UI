import { AuthError, ConflictError } from '../../data/errors';
import { defaultFor, isDrawingsKey, type StateKey, type StateValue } from './schema';
import type { PrefsStore } from './store';

export type PrefStatus = 'loading' | 'ready' | 'saving' | 'error';
export type Updater<K extends StateKey> = (prev: StateValue<K>) => StateValue<K>;
export interface PrefSnapshot<K extends StateKey> {
  value: StateValue<K>;
  status: PrefStatus;
  /**
   * The first read failed, so `value` is the defaults and not what is saved. Unlike `status` "error", which a failed save
   * also gives (over a value that was read), this is only ever the read: a page that must not write over what it could
   * not see checks this. It clears when a read works, or when a save lands on the stored value.
   */
  readFailed: boolean;
}

export const DEBOUNCE_MS = 500;

/** A key that waits longer for its pause: a chart layout changes in bursts (a drag, a run of keystrokes), and the spec saves it after 1 s (section 9.5). */
export const KEY_DEBOUNCE_MS: Partial<Record<StateKey, number>> = { layouts: 1000 };

/** A stock's drawings wait as long: a drag or a run of styles is a burst too (design 9.2). */
export const DRAWINGS_DEBOUNCE_MS = 1000;

/** How long a key waits after its last change before it is saved. */
function debounceFor(key: StateKey): number {
  return isDrawingsKey(key) ? DRAWINGS_DEBOUNCE_MS : (KEY_DEBOUNCE_MS[key] ?? DEBOUNCE_MS);
}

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
  /** That save is a page-exit flush, so it must outlive the page. */
  keepaliveAfter: boolean;
  /** The first read failed; the next subscribe tries it again. */
  readFailed: boolean;
  /** Resolved when nothing is in flight any more (`flushAll` waits on these). */
  idleWaiters: (() => void)[];
}

export interface PrefsController {
  subscribe(key: StateKey, listener: () => void): () => void;
  snapshot<K extends StateKey>(key: K): PrefSnapshot<K>;
  update<K extends StateKey>(key: K, fn: Updater<K>): void;
  /**
   * Sends whatever is waiting for the debounce now, with `keepalive` so it survives the page going away, and resolves
   * once nothing is in flight. Does nothing after `dispose`.
   */
  flushAll(): Promise<void>;
  /**
   * Retires the controller for good: waiting saves are dropped, no further request is started, and the results of
   * requests already in flight are ignored. Called when the signed-in user changes, so nothing is sent as the wrong user.
   */
  dispose(): void;
}

export interface PrefsControllerOptions {
  /** A read or save was refused with 401: the session is gone. Called for each refusal. */
  onAuthError?: () => void;
}

const apply = (value: unknown, fn: AnyUpdater) => fn(value);

/**
 * One shared copy of each saved key, so every `usePref` on the same key sees the same value. Updates apply at once,
 * and a burst of them becomes one put. Nothing here throws: a failed save sets status "error" and keeps the value.
 */
export function createPrefsController(store: PrefsStore, debounceMs?: number, options: PrefsControllerOptions = {}): PrefsController {
  const entries = new Map<StateKey, Entry>();
  let disposed = false;

  function entryFor(key: StateKey): Entry {
    let entry = entries.get(key);
    if (!entry) {
      const initial = defaultFor(key);
      entry = {
        base: initial,
        version: 0,
        pending: [],
        current: initial,
        snapshot: { value: initial, status: 'loading', readFailed: false },
        listeners: new Set(),
        timer: null,
        started: false,
        busy: false,
        flushAfter: false,
        keepaliveAfter: false,
        readFailed: false,
        idleWaiters: [],
      };
      entries.set(key, entry);
    }
    return entry;
  }

  /** Publishes the new state, but only if the value or the status really changed. */
  function emit(entry: Entry, status: PrefStatus): void {
    const { snapshot } = entry;
    if (snapshot.status === status && snapshot.readFailed === entry.readFailed && Object.is(snapshot.value, entry.current)) return;
    entry.snapshot = { value: entry.current as StateValue<StateKey>, status, readFailed: entry.readFailed };
    entry.listeners.forEach((listener) => listener());
  }

  /** A stored null, or version 0, means nothing is saved. */
  const stored = (key: StateKey, value: unknown, version: number) => (value === null || version === 0 ? defaultFor(key) : value);

  function schedule(key: StateKey, entry: Entry): void {
    if (disposed) return;
    if (entry.timer !== null) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      request(key, entry, false);
    }, debounceMs ?? debounceFor(key));
  }

  /** Saves now, or right after the request in flight. */
  function request(key: StateKey, entry: Entry, keepalive: boolean): void {
    if (entry.busy) {
      entry.flushAfter = true;
      entry.keepaliveAfter ||= keepalive;
    } else {
      void flush(key, entry, keepalive);
    }
  }

  function finish(key: StateKey, entry: Entry): void {
    entry.busy = false;
    const again = entry.flushAfter;
    const keepalive = entry.keepaliveAfter;
    entry.flushAfter = false;
    entry.keepaliveAfter = false;
    if (again && !disposed && entry.pending.length > 0) void flush(key, entry, keepalive);
    if (!entry.busy) {
      const waiters = entry.idleWaiters.splice(0);
      waiters.forEach((resolve) => resolve());
    }
  }

  async function load(key: StateKey, entry: Entry): Promise<void> {
    entry.busy = true;
    entry.readFailed = false;
    try {
      const result = await store.get(key);
      if (!disposed) {
        entry.base = stored(key, result.value, result.version);
        entry.version = result.version;
        entry.current = entry.pending.reduce(apply, entry.base);
        emit(entry, entry.pending.length > 0 ? 'saving' : 'ready');
      }
    } catch (error) {
      // Defaults stay. The next update puts at version 0 and a 409 brings in whatever the store holds,
      // and the next subscribe reads again.
      if (!disposed) {
        if (error instanceof AuthError) options.onAuthError?.();
        entry.readFailed = true;
        emit(entry, 'error');
      }
    }
    finish(key, entry);
  }

  /** Puts the optimistic value. On a 409, re-applies every pending update on the stored value and puts once more. */
  async function save(key: StateKey, entry: Entry, keepalive: boolean): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (disposed) return;
      const sent = entry.pending.length;
      const value = entry.current;
      try {
        const version = await store.put(key, value as StateValue<StateKey>, entry.version, keepalive ? { keepalive } : undefined);
        if (disposed) return;
        entry.readFailed = false;
        entry.base = value;
        entry.version = version;
        entry.pending = entry.pending.slice(sent);
        emit(entry, entry.pending.length > 0 ? 'saving' : 'ready');
        return;
      } catch (error) {
        if (disposed) return;
        if (!(error instanceof ConflictError)) {
          if (error instanceof AuthError) options.onAuthError?.();
          emit(entry, 'error'); // the value stays; the next update retries with everything pending
          return;
        }
        entry.readFailed = false;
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

  async function flush(key: StateKey, entry: Entry, keepalive: boolean): Promise<void> {
    if (disposed || entry.busy || entry.pending.length === 0) return;
    entry.busy = true;
    emit(entry, 'saving');
    try {
      await save(key, entry, keepalive);
    } finally {
      finish(key, entry);
    }
  }

  /** Begins the first read; a subscribe (not an update) also retries a first read that failed. */
  function start(key: StateKey, entry: Entry, retryFailedRead: boolean): void {
    if (disposed) return;
    if (!entry.started) {
      entry.started = true;
      void load(key, entry);
    } else if (retryFailedRead && entry.readFailed && !entry.busy) {
      void load(key, entry);
    }
  }

  return {
    subscribe(key, listener) {
      const entry = entryFor(key);
      entry.listeners.add(listener);
      start(key, entry, true);
      return () => {
        entry.listeners.delete(listener);
      };
    },

    snapshot<K extends StateKey>(key: K) {
      return entryFor(key).snapshot as PrefSnapshot<K>;
    },

    update<K extends StateKey>(key: K, fn: Updater<K>) {
      if (disposed) return;
      const entry = entryFor(key);
      start(key, entry, false);
      const updater = fn as AnyUpdater;
      entry.pending.push(updater);
      entry.current = updater(entry.current);
      emit(entry, entry.snapshot.status === 'loading' ? 'loading' : 'saving');
      schedule(key, entry);
    },

    flushAll() {
      if (disposed) return Promise.resolve();
      const settled: Promise<void>[] = [];
      for (const [key, entry] of entries) {
        if (entry.timer !== null || entry.pending.length > 0) {
          if (entry.timer !== null) clearTimeout(entry.timer);
          entry.timer = null;
          request(key, entry, true);
        }
        if (entry.busy) settled.push(new Promise<void>((resolve) => entry.idleWaiters.push(resolve)));
      }
      return Promise.all(settled).then(() => undefined);
    },

    dispose() {
      disposed = true;
      for (const entry of entries.values()) {
        if (entry.timer !== null) clearTimeout(entry.timer);
        entry.timer = null;
        entry.flushAfter = false;
      }
    },
  };
}
