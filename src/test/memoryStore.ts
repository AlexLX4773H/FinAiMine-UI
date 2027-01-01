// A prefs store in memory that records what was saved, for the tests of what is saved and when.
import { ConflictError } from '../data/errors';
import { createPrefsController, type PrefsController } from '../lib/prefs/controller';
import type { PrefsStore } from '../lib/prefs/store';

/** A store with nothing saved, which takes every save. */
export const emptyStore: PrefsStore = {
  get: async () => ({ value: null, version: 0 }),
  put: async (_key, _value, version) => version + 1,
};

export interface MemoryStore {
  controller: PrefsController;
  /** Every put, in order. */
  puts: Array<{ key: string; value: unknown }>;
  stored: (key: string) => unknown;
  seed: (key: string, value: unknown) => void;
  /** Holds the reads of a key until the returned function is called. */
  hold: (key: string) => () => void;
  /** Makes the reads of a key fail, as an unreachable server does. */
  failReads: (key: string) => void;
  /** Lets the reads of a key work again. */
  healReads: (key: string) => void;
  /** Makes the saves of a key fail, as an unreachable server does, once its value has been read. */
  failWrites: (key: string) => void;
  /** Holds the saves of a key until the returned function is called. */
  holdWrites: (key: string) => () => void;
}

export function createMemoryStore(): MemoryStore {
  const state = new Map<string, { value: unknown; version: number }>();
  const puts: MemoryStore['puts'] = [];
  const gates = new Map<string, Promise<void>>();
  const failing = new Set<string>();
  const failingWrites = new Set<string>();
  const writeGates = new Map<string, Promise<void>>();
  const store: PrefsStore = {
    get: async (key) => {
      await gates.get(key);
      if (failing.has(key)) throw new Error('unreachable');
      const found = state.get(key) ?? { value: null, version: 0 };
      return found as { value: never; version: number };
    },
    put: async (key, value, version) => {
      await writeGates.get(key);
      if (failingWrites.has(key)) throw new Error('unreachable');
      const found = state.get(key) ?? { value: null, version: 0 };
      if (found.version !== version) throw new ConflictError(found.value, found.version);
      puts.push({ key, value });
      state.set(key, { value, version: version + 1 });
      return version + 1;
    },
  };
  return {
    controller: createPrefsController(store),
    puts,
    stored: (key) => state.get(key)?.value ?? null,
    seed: (key, value) => state.set(key, { value, version: 1 }),
    hold: (key) => {
      let release!: () => void;
      gates.set(key, new Promise<void>((resolve) => (release = resolve)));
      return release;
    },
    failReads: (key) => failing.add(key),
    healReads: (key) => failing.delete(key),
    failWrites: (key) => failingWrites.add(key),
    holdWrites: (key) => {
      let release!: () => void;
      writeGates.set(key, new Promise<void>((resolve) => (release = resolve)));
      return release;
    },
  };
}
