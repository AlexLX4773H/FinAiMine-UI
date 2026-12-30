import { defaultFor, isStateKey, isUsKey, type StateKey, type WatchItem } from './schema';

export interface RecoveryOwner {
  accountId: string;
  storage?: Storage;
}

// Startup edits were made against defaults. Replay additions without erasing a list
// the server already had, and leave untouched preference fields alone.
function replay(key: StateKey, value: Record<string, unknown>) {
  const defaults = defaultFor(key) as unknown as Record<string, unknown>;
  const patch = Object.fromEntries(Object.entries(value).filter(([field, next]) =>
    Object.prototype.hasOwnProperty.call(defaults, field) && JSON.stringify(next) !== JSON.stringify(defaults[field]),
  ));
  return (previous: unknown) => {
    const base = previous as Record<string, unknown>;
    const result = { ...base, ...patch };
    const list = key === 'us:watchlist' ? 'items' : 'recent';
    if (Array.isArray(patch[list]) && Array.isArray(base[list])) {
      const added = patch[list] as WatchItem[];
      const kept = (base[list] as WatchItem[]).filter((item) => !added.some((next) => next.id === item.id && next.kind === item.kind));
      result[list] = list === 'items' ? [...kept, ...added] : [...added, ...kept].slice(0, 5);
    }
    return result;
  };
}

export function startupRecovery(owner: RecoveryOwner) {
  const prefix = 'finaimine:pending-us:' + encodeURIComponent(owner.accountId) + ':';
  const pending = new Map<StateKey, string>();
  return {
    save(key: StateKey, value: unknown) {
      try {
        const raw = JSON.stringify(value);
        (owner.storage ?? localStorage).setItem(prefix + key, raw);
        pending.set(key, raw);
      } catch {
        // The live controller still waits for startup if storage is unavailable.
      }
    },
    restore(apply: (key: StateKey, update: (previous: unknown) => unknown) => void) {
      try {
        const storage = owner.storage ?? localStorage;
        for (let i = 0; i < storage.length; i++) {
          const name = storage.key(i);
          if (!name?.startsWith(prefix)) continue;
          const key = name.slice(prefix.length);
          if (!isStateKey(key) || !isUsKey(key)) continue;
          const raw = storage.getItem(name);
          if (!raw) continue;
          const value: unknown = JSON.parse(raw);
          if (!value || typeof value !== 'object') continue;
          pending.set(key, raw);
          apply(key, replay(key, value as Record<string, unknown>));
        }
      } catch {
        // Browser storage is optional.
      }
    },
    confirm(key: StateKey) {
      const raw = pending.get(key);
      if (!raw) return;
      try {
        const storage = owner.storage ?? localStorage;
        if (storage.getItem(prefix + key) === raw) storage.removeItem(prefix + key);
        pending.delete(key);
      } catch {
        // Retrying an already saved addition is idempotent.
      }
    },
  };
}
