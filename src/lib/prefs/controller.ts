import { AccountChangedError, AuthError, ConflictError, TooLargeError, UsAccessDeniedError } from '../../data/errors';
import { normaliseFormulas, normalisePrefs, normaliseUsPrefs } from './normalise';
import { startupRecovery, type RecoveryOwner } from './recovery';
import { baseKey, defaultFor, isDrawingsKey, isUsKey, type StateKey, type StateValue } from './schema';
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

/**
 * Why a save did not land. "unavailable": the server could not be reached (or answered with an error); the value is kept
 * and sending it again may work. "conflict": another tab saved first, twice running, and the change was dropped.
 * "too-large": the server refuses the value's size, so sending it again cannot work until something is removed from it.
 */
export type SaveFailureKind = 'unavailable' | 'conflict' | 'too-large';
export interface SaveFailure {
  key: StateKey;
  kind: SaveFailureKind;
}

export const DEBOUNCE_MS = 500;

/** A key that waits longer for its pause: a chart layout changes in bursts (a drag, a run of keystrokes), and the spec saves it after 1 s (section 9.5). */
export const KEY_DEBOUNCE_MS: Partial<Record<StateKey, number>> = { layouts: 1000, 'us:layouts': 1000 };

/** A stock's drawings wait as long: a drag or a run of styles is a burst too (design 9.2). */
export const DRAWINGS_DEBOUNCE_MS = 1000;

/** How long a key waits after its last change before it is saved. */
function debounceFor(key: StateKey): number {
  return isDrawingsKey(key) ? DRAWINGS_DEBOUNCE_MS : (KEY_DEBOUNCE_MS[baseKey(key)] ?? DEBOUNCE_MS);
}

type AnyUpdater = (prev: unknown) => unknown;

interface Entry {
  key: StateKey;
  /** Why the last save failed; null once one lands (or the report is dismissed). */
  failure: SaveFailureKind | null;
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

/**
 * What may happen to `us:` keys. "off": nothing, the account has no US access. "starting": it has, but its local US values
 * are still on their way to the server, so changes are kept and no request is sent. "on": they work like any other key.
 */
export type UsSaving = 'off' | 'starting' | 'on';

export interface PrefsController {
  subscribe(key: StateKey, listener: () => void): () => void;
  snapshot<K extends StateKey>(key: K): PrefSnapshot<K>;
  /** The saves that have not landed, one per key. The same array until it changes. */
  failures: () => readonly SaveFailure[];
  subscribeFailures(listener: () => void): () => void;
  /** Sends again every value whose save failed because the server could not be reached. Not one that is too large. */
  retry(): void;
  /** Stops reporting a failure (a conflict's dropped change, or a value that is too large). The value is not touched. */
  dismiss(key: StateKey): void;
  /**
   * Saves `key` now, without waiting for the pause, and says whether everything waiting for it landed. For an action the
   * user asked to be saved, which confirms only once it is.
   */
  save(key: StateKey): Promise<boolean>;
  update<K extends StateKey>(key: K, fn: Updater<K>): void;
  /**
   * Sends whatever is waiting for the debounce now, with `keepalive` so it survives the page going away, and resolves
   * once nothing is in flight. Does nothing after `dispose`.
   */
  flushAll(): Promise<void>;
  /**
   * Says what may happen to `us:` keys. "off" forgets every `us:` entry (timers, pending saves, failure notices); "on"
   * starts the reads that were waited for, and saves the changes made since "starting".
   */
  setUsSaving(state: UsSaving): void;
  /** Restart deferred work when the owner has been confirmed again. */
  resume(): void;
  /**
   * Retires the controller for good: waiting saves are dropped, no further request is started, and the results of
   * requests already in flight are ignored. Called when the signed-in user changes, so nothing is sent as the wrong user.
   */
  dispose(): void;
}

export interface PrefsControllerOptions {
  /** A read or save was refused with 401: the session is gone. Called for each refusal. */
  onAuthError?: () => void;
  /** A save was refused with 412 because the active account changed in another tab. */
  onAccountChanged?: () => void;
  /** A `us:` read or save was refused with 403 (`UsAccessDeniedError`). */
  onUsAccessDenied?: () => void;
  /** What may happen to `us:` keys at first. Defaults to "on". */
  usSaving?: UsSaving;
  canRequest?: (us: boolean) => boolean;
  recovery?: RecoveryOwner;
}

const apply = (value: unknown, fn: AnyUpdater) => fn(value);

/**
 * One shared copy of each saved key, so every `usePref` on the same key sees the same value. Updates apply at once,
 * and a burst of them becomes one put. Nothing here throws: a failed save sets status "error" and keeps the value.
 */
export function createPrefsController(store: PrefsStore, debounceMs?: number, options: PrefsControllerOptions = {}): PrefsController {
  const entries = new Map<StateKey, Entry>();
  const startupEdits = new Map<StateKey, unknown>();
  const recovery = options.recovery && startupRecovery(options.recovery);
  let disposed = false;
  let usSaving = options.usSaving ?? 'on';
  let failureList: readonly SaveFailure[] = [];
  const failureListeners = new Set<() => void>();

  /** Whether a request for this key may be sent. */
  const canUse = (key: StateKey) => !disposed && (usSaving === 'on' || !isUsKey(key))
    && (options.canRequest?.(isUsKey(key)) ?? true);

  function rebuildFailures(): void {
    failureList = [...entries.values()].flatMap((e) => (e.failure === null ? [] : [{ key: e.key, kind: e.failure }]));
    failureListeners.forEach((listener) => listener());
  }

  function setFailure(entry: Entry, kind: SaveFailureKind | null): void {
    if (entry.failure === kind) return;
    entry.failure = kind;
    rebuildFailures();
  }

  function clearUsEntries(): void {
    startupEdits.clear();
    let failureChanged = false;
    const toNotify: Set<() => void>[] = [];
    for (const [key, entry] of [...entries]) {
      if (!isUsKey(key)) continue;
      if (entry.timer !== null) clearTimeout(entry.timer);
      entry.timer = null;
      entry.flushAfter = false;
      entry.keepaliveAfter = false;
      entry.pending = [];
      entry.started = false;
      entry.readFailed = false;
      entry.version = 0;
      if (entry.failure !== null) {
        entry.failure = null;
        failureChanged = true;
      }
      const waiters = entry.idleWaiters.splice(0);
      waiters.forEach((resolve) => resolve());
      const listeners = entry.listeners;
      if (listeners.size === 0) {
        entries.delete(key);
      } else {
        // Replace the entry object so any in-flight request checking `entries.get(key) !== entry` is ignored.
        const initial = defaultFor(key);
        entries.set(key, {
          key,
          failure: null,
          base: initial,
          version: 0,
          pending: [],
          current: initial,
          snapshot: { value: initial, status: 'loading', readFailed: false },
          listeners,
          timer: null,
          started: false,
          busy: false,
          flushAfter: false,
          keepaliveAfter: false,
          readFailed: false,
          idleWaiters: [],
        });
        toNotify.push(listeners);
      }
    }
    if (failureChanged) rebuildFailures();
    for (const listeners of toNotify) listeners.forEach((listener) => listener());
  }

  function entryFor(key: StateKey): Entry {
    let entry = entries.get(key);
    if (!entry) {
      const initial = defaultFor(key);
      entry = {
        key,
        failure: null,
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

  /**
   * A stored null, or version 0, means nothing is saved. What is saved is made whole before anything reads it (see
   * `normalise.ts`): this is where every value from a store, the server's or the browser's, comes in.
   */
  const stored = (key: StateKey, value: unknown, version: number) => {
    if (value === null || version === 0) return defaultFor(key);
    if (key === 'prefs') return normalisePrefs(value);
    if (key === 'us:prefs') return normaliseUsPrefs(value);
    if (key === 'formulas') return normaliseFormulas(value);
    return value;
  };

  function schedule(key: StateKey, entry: Entry): void {
    if (!canUse(key)) return;
    if (entry.timer !== null) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      request(key, entry, false);
    }, debounceMs ?? debounceFor(key));
  }

  /** Saves now, or right after the request in flight. */
  function request(key: StateKey, entry: Entry, keepalive: boolean): void {
    if (!canUse(key)) return;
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
    if (again && canUse(key) && entries.get(key) === entry && entry.pending.length > 0) void flush(key, entry, keepalive);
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
      if (canUse(key) && entries.get(key) === entry) {
        entry.base = stored(key, result.value, result.version);
        entry.version = result.version;
        entry.current = entry.pending.reduce(apply, entry.base);
        emit(entry, entry.pending.length > 0 ? 'saving' : 'ready');
      }
    } catch (error) {
      // Defaults stay. The next update puts at version 0 and a 409 brings in whatever the store holds,
      // and the next subscribe reads again.
      if (canUse(key) && entries.get(key) === entry) {
        if (error instanceof AccountChangedError) options.onAccountChanged?.();
        if (error instanceof AuthError) options.onAuthError?.();
        if (error instanceof UsAccessDeniedError) options.onUsAccessDenied?.();
        entry.readFailed = true;
        emit(entry, 'error');
      }
    }
    if (!canUse(key)) entry.started = false;
    finish(key, entry);
  }

  /** Puts the optimistic value. On a 409, re-applies every pending update on the stored value and puts once more. */
  async function save(key: StateKey, entry: Entry, keepalive: boolean): Promise<void> {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!canUse(key) || entries.get(key) !== entry) return;
      const sent = entry.pending.length;
      const value = entry.current;
      try {
        const version = await store.put(key, value as StateValue<StateKey>, entry.version, keepalive ? { keepalive } : undefined);
        if (!canUse(key) || entries.get(key) !== entry) return;
        entry.readFailed = false;
        entry.base = value;
        entry.version = version;
        setFailure(entry, null);
        entry.pending = entry.pending.slice(sent);
        if (!entry.pending.length) {
          startupEdits.delete(key);
          recovery?.confirm(key);
        }
        emit(entry, entry.pending.length > 0 ? 'saving' : 'ready');
        return;
      } catch (error) {
        if (!canUse(key) || entries.get(key) !== entry) return;
        if (!(error instanceof ConflictError)) {
          if (error instanceof AccountChangedError) {
            disposed = true;
            for (const other of entries.values()) {
              if (other.timer !== null) clearTimeout(other.timer);
              other.timer = null;
              other.flushAfter = false;
              other.pending = [];
            }
            options.onAccountChanged?.();
            return;
          }
          if (error instanceof AuthError) options.onAuthError?.();
          if (error instanceof UsAccessDeniedError) options.onUsAccessDenied?.();
          // The value stays. A new update, or Try again, sends it with everything pending; too large is not sent again until then.
          setFailure(entry, error instanceof TooLargeError ? 'too-large' : 'unavailable');
          emit(entry, 'error');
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
          setFailure(entry, 'conflict');
          emit(entry, 'error');
          return;
        }
        entry.current = entry.pending.reduce(apply, entry.base);
        emit(entry, 'saving');
      }
    }
  }

  async function flush(key: StateKey, entry: Entry, keepalive: boolean): Promise<void> {
    if (!canUse(key) || entries.get(key) !== entry || entry.busy || entry.pending.length === 0) return;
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
    if (!canUse(key)) return;
    if (!entry.started) {
      entry.started = true;
      void load(key, entry);
    } else if (retryFailedRead && entry.readFailed && !entry.busy) {
      void load(key, entry);
    }
  }

  function restoreStartupEdits() {
    if (usSaving === 'off') return;
    recovery?.restore((key, update) => {
      const entry = entryFor(key);
      if (entry.pending.length) return;
      entry.pending.push(update);
      entry.current = update(entry.current);
      emit(entry, 'loading');
    });
  }
  restoreStartupEdits();

  function resume() {
    for (const [key, entry] of entries) {
      if (!canUse(key)) continue;
      if (entry.listeners.size || entry.pending.length) start(key, entry, false);
      if (!entry.pending.length || entry.timer !== null || entry.failure) continue;
      if (entry.idleWaiters.length) request(key, entry, true);
      else schedule(key, entry);
    }
  }
  resume();

  return {
    resume,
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

    failures: () => failureList,

    subscribeFailures(listener) {
      failureListeners.add(listener);
      return () => {
        failureListeners.delete(listener);
      };
    },

    retry() {
      if (disposed) return;
      for (const [key, entry] of entries) {
        if (canUse(key) && entry.failure === 'unavailable' && entry.pending.length > 0) request(key, entry, false);
      }
    },

    dismiss(key) {
      const entry = entries.get(key);
      if (!entry || entry.failure === null) return;
      const wasConflict = entry.failure === 'conflict';
      setFailure(entry, null);
      // A dropped change leaves the stored value on show, saved; a value too large is still unsaved, so it stays an error.
      if (wasConflict && entry.pending.length === 0 && !entry.busy) emit(entry, 'ready');
    },

    save(key) {
      if (!canUse(key)) return Promise.resolve(false);
      const entry = entryFor(key);
      start(key, entry, false);
      if (entry.timer !== null) clearTimeout(entry.timer);
      entry.timer = null;
      if (entry.pending.length > 0) request(key, entry, false);
      return new Promise<boolean>((resolve) => {
        const done = () =>
          resolve(canUse(key) && entries.get(key) === entry && entry.pending.length === 0 && entry.failure === null && !entry.readFailed);
        if (entry.busy) entry.idleWaiters.push(done);
        else done();
      });
    },

    update<K extends StateKey>(key: K, fn: Updater<K>) {
      if (disposed || (usSaving === 'off' && isUsKey(key))) return;
      const entry = entryFor(key);
      start(key, entry, false);
      const updater = fn as AnyUpdater;
      entry.pending.push(updater);
      entry.current = updater(entry.current);
      if (usSaving === 'starting' && isUsKey(key)) startupEdits.set(key, entry.current);
      emit(entry, entry.snapshot.status === 'loading' ? 'loading' : 'saving');
      schedule(key, entry);
    },

    flushAll() {
      if (disposed) return Promise.resolve();
      const settled: Promise<void>[] = [];
      for (const [key, entry] of entries) {
        if (startupEdits.has(key)) recovery?.save(key, startupEdits.get(key));
        if (usSaving === 'starting' && isUsKey(key) && entry.pending.length) {
          settled.push(new Promise<void>((resolve) => entry.idleWaiters.push(resolve)));
          continue;
        }
        if (!canUse(key)) continue;
        // A value the server refused for its size is not sent again as the page is hidden, unless it has changed since.
        const parked = entry.failure === 'too-large' && entry.timer === null;
        if (!parked && (entry.timer !== null || entry.pending.length > 0)) {
          if (entry.timer !== null) clearTimeout(entry.timer);
          entry.timer = null;
          request(key, entry, true);
        }
        if (entry.busy) settled.push(new Promise<void>((resolve) => entry.idleWaiters.push(resolve)));
      }
      return Promise.all(settled).then(() => undefined);
    },

    setUsSaving(state) {
      if (disposed || usSaving === state) return;
      const previous = usSaving;
      usSaving = state;
      if (previous === 'off') restoreStartupEdits();
      if (state === 'off') {
        clearUsEntries();
        return;
      }
      if (state === 'on') resume();
    },

    dispose() {
      disposed = true;
      for (const entry of entries.values()) {
        entry.idleWaiters.splice(0).forEach((resolve) => resolve());
        if (entry.timer !== null) clearTimeout(entry.timer);
        entry.timer = null;
        entry.flushAfter = false;
      }
    },
  };
}
