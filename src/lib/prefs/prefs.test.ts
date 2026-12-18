import { describe, expect, it, vi } from 'vitest';
import { AuthError, ConflictError, TooLargeError, UnavailableError } from '../../data/errors';
import { createFakeStateServer } from '../../test/fakeStateServer';
import { urlOf } from '../../test/urlOf';
import { DEFAULTS, defaultFor, isStateKey, SCHEMA_VERSION, type StateKey, type WatchlistState } from './schema';
import { createLocalStore, createServerStore, listLocalMigrationKeys, migrateLocalToServer } from './store';

const API = 'http://api.test';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  clear() {
    this.data.clear();
  }
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  key(index: number) {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  keys() {
    return [...this.data.keys()];
  }
}

const watch = (...ids: string[]): WatchlistState => ({ items: ids.map((id) => ({ kind: 'stock', id })) });

describe('local store', () => {
  it('local roundtrip namespaced by user', async () => {
    const storage = new MemoryStorage();
    const alex = createLocalStore('alex', storage);
    const sam = createLocalStore('sam', storage);

    expect(await alex.get('watchlist')).toEqual({ value: null, version: 0 });
    expect(await alex.put('watchlist', watch('TCS'), 0)).toBe(1);
    expect(await alex.put('watchlist', watch('TCS', 'INFY'), 1)).toBe(2);

    expect(await alex.get('watchlist')).toEqual({ value: watch('TCS', 'INFY'), version: 2 });
    expect(await sam.get('watchlist')).toEqual({ value: null, version: 0 });
    expect(JSON.parse(storage.getItem('finaimine:alex:watchlist') ?? '')).toEqual({
      schema: SCHEMA_VERSION,
      version: 2,
      value: watch('TCS', 'INFY'),
    });
    expect(storage.keys()).toEqual(['finaimine:alex:watchlist']);
  });

  it('falls back to defaults on corrupt or old data', async () => {
    const storage = new MemoryStorage();
    const store = createLocalStore('alex', storage);

    for (const raw of ['{', JSON.stringify({ schema: 0 }), JSON.stringify({ schema: 0, version: 3, value: watch('TCS') }), 'null', '"x"']) {
      storage.setItem('finaimine:alex:watchlist', raw);
      expect(await store.get('watchlist')).toEqual({ value: null, version: 0 });
    }

    // The bad value is overwritten by the next save, which starts again at version 1.
    expect(await store.put('watchlist', watch('TCS'), 0)).toBe(1);
    expect(await store.get('watchlist')).toEqual({ value: watch('TCS'), version: 1 });
  });

  it('refuses a stale put with the stored value', async () => {
    const storage = new MemoryStorage();
    const store = createLocalStore('alex', storage);
    await store.put('watchlist', watch('TCS'), 0);

    const error = await store.put('watchlist', watch('INFY'), 0).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).value).toEqual(watch('TCS'));
    expect((error as ConflictError).version).toBe(1);
  });

  it('reports an unwritable storage as unavailable, not as a crash', async () => {
    const storage = new MemoryStorage();
    storage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    const store = createLocalStore('alex', storage);
    await expect(store.put('watchlist', watch('TCS'), 0)).rejects.toBeInstanceOf(UnavailableError);
  });

  it('lists the fixed keys and only this user\'s drawings keys for migration', () => {
    const storage = new MemoryStorage();
    storage.setItem('finaimine:alex:drawings:M&M', '{}');
    storage.setItem('finaimine:alex:drawings:BAJAJ-AUTO', '{}');
    storage.setItem('finaimine:sam:drawings:TCS', '{}');
    storage.setItem('finaimine:alex:drawings:lower case', '{}');
    storage.setItem('finaimine:alex:other', '{}');
    storage.setItem('unrelated', '{}');

    expect(listLocalMigrationKeys('alex', storage)).toEqual([
      'watchlist',
      'layouts',
      'formulas',
      'prefs',
      'drawings:M&M',
      'drawings:BAJAJ-AUTO',
    ]);
  });
});

describe('server store', () => {
  it('server put sends version and returns new version', async () => {
    const server = createFakeStateServer();
    const store = createServerStore(`${API}/`, server.fetchFn);

    expect(await store.get('watchlist')).toEqual({ value: null, version: 0 });
    expect(await store.put('watchlist', watch('TCS'), 0)).toBe(1);

    const [put] = server.puts();
    expect(put.url).toBe(`${API}/api/me/state/watchlist`);
    expect(put.body).toEqual({ value: watch('TCS'), version: 0 });
    expect(put.init.credentials).toBe('include');
    expect(new Headers(put.init.headers).get('Content-Type')).toBe('application/json');
    expect(server.gets()[0].init.credentials).toBe('include');

    expect(await store.get('watchlist')).toEqual({ value: watch('TCS'), version: 1 });
  });

  it('a 409 carries the stored value and version, so an update can be re-applied on top and put again', async () => {
    // The server holds ["TCS"] at v2; this client last read v1 and adds INFY. The hook does the re-applying
    // ("re-applies the update after a 409" in usePref.test.tsx); here the store must hand back what it needs.
    const server = createFakeStateServer();
    server.seed('watchlist', watch('TCS'), 2);
    const store = createServerStore(API, server.fetchFn);

    const error = await store.put('watchlist', watch('INFY'), 1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    const conflict = error as ConflictError<WatchlistState>;
    expect(conflict.value).toEqual(watch('TCS'));
    expect(conflict.version).toBe(2);

    // Re-applying "add INFY" on top of the server's value and putting with the server's version lands as v3.
    const merged = { items: [...conflict.value.items, { kind: 'stock' as const, id: 'INFY' }] };
    expect(await store.put('watchlist', merged, conflict.version)).toBe(3);
    expect(server.stored('watchlist')).toEqual({ value: watch('TCS', 'INFY'), version: 3 });
  });

  it('drawings keys accept symbols with & and -', async () => {
    const server = createFakeStateServer();
    const store = createServerStore(API, server.fetchFn);

    for (const symbol of ['M&M', 'BAJAJ-AUTO']) {
      const key = `drawings:${symbol}` as const;
      expect(isStateKey(key)).toBe(true);
      await store.put(key, { overlays: [{ name: 'line' }] }, 0);
      expect(await store.get(key)).toEqual({ value: { overlays: [{ name: 'line' }] }, version: 1 });
    }
    expect(server.requests[0].url).toBe(`${API}/api/me/state/drawings%3AM%26M`);
    expect(server.requests.map((r) => r.key)).toContain('drawings:BAJAJ-AUTO');
    expect(isStateKey('drawings:lower')).toBe(false);
    expect(isStateKey('drawings:')).toBe(false);
    expect(isStateKey('other')).toBe(false);
  });

  it('sends keepalive only when asked', async () => {
    const server = createFakeStateServer();
    const store = createServerStore(API, server.fetchFn);
    await store.put('watchlist', watch('TCS'), 0);
    await store.put('watchlist', watch('TCS', 'INFY'), 1, { keepalive: true });
    const [plain, kept] = server.puts();
    expect(plain.init.keepalive).toBeUndefined();
    expect(kept.init.keepalive).toBe(true);
  });

  it('treats a request that never answers as unavailable after 10 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const hang = vi.fn<typeof fetch>(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          }),
      );
      const outcome = createServerStore(API, hang)
        .get('watchlist')
        .catch((e: unknown) => e);
      let settled = false;
      void outcome.then(() => (settled = true));
      await vi.advanceTimersByTimeAsync(9_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await outcome).toBeInstanceOf(UnavailableError);
    } finally {
      vi.useRealTimers();
    }
  });

  it('maps statuses and network failures to the data layer errors', async () => {
    const server = createFakeStateServer();
    const store = createServerStore(API, server.fetchFn);
    const detail = (status: number, body: unknown = { detail: 'x' }) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

    server.respondWith(() => detail(401));
    await expect(store.get('prefs')).rejects.toBeInstanceOf(AuthError);
    await expect(store.put('prefs', DEFAULTS.prefs, 0)).rejects.toBeInstanceOf(AuthError);

    for (const status of [500, 503, 400]) {
      server.respondWith(() => detail(status));
      const error = await store.put('prefs', DEFAULTS.prefs, 0).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(UnavailableError);
      expect((error as UnavailableError).status).toBe(status);
    }

    // 413 is its own error: the value is too large, and sending it again cannot work.
    server.respondWith(() => detail(413));
    await expect(store.put('prefs', DEFAULTS.prefs, 0)).rejects.toBeInstanceOf(TooLargeError);

    server.respondWith(() => new Response('<html>proxy</html>', { status: 200 }));
    await expect(store.get('prefs')).rejects.toBeInstanceOf(UnavailableError);

    server.respondWith(() => detail(409, { detail: 'no state in this body' }));
    await expect(store.put('prefs', DEFAULTS.prefs, 0)).rejects.toBeInstanceOf(UnavailableError);

    server.fetchFn.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    server.respondWith(null);
    const error = await store.get('prefs').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as UnavailableError).status).toBeNull();
  });
});

describe('migrateLocalToServer', () => {
  it('migrates local to empty server once', async () => {
    const storage = new MemoryStorage();
    const local = createLocalStore('alex', storage);
    await local.put('watchlist', watch('TCS'), 0);
    await local.put('drawings:M&M', { overlays: [{ name: 'line' }] }, 0);
    const otherUser = createLocalStore('sam', storage);
    await otherUser.put('watchlist', watch('WIPRO'), 0);

    const server = createFakeStateServer();
    const remote = createServerStore(API, server.fetchFn);
    const keys = listLocalMigrationKeys('alex', storage);

    await migrateLocalToServer(local, remote, keys);

    expect(server.stored('watchlist')).toEqual({ value: watch('TCS'), version: 1 });
    expect(server.stored('drawings:M&M')).toEqual({ value: { overlays: [{ name: 'line' }] }, version: 1 });
    expect(server.puts().map((r) => r.key)).toEqual(['watchlist', 'drawings:M&M']);
    // Alex's keys are gone from local storage; Sam's are untouched.
    expect(storage.keys()).toEqual(['finaimine:sam:watchlist']);

    await migrateLocalToServer(local, remote, listLocalMigrationKeys('alex', storage));
    expect(server.puts()).toHaveLength(2);
    expect(server.stored('watchlist').version).toBe(1);
  });

  it('keeps the local copy when the server already has state, and leaves the server unchanged', async () => {
    const storage = new MemoryStorage();
    const local = createLocalStore('alex', storage);
    await local.put('watchlist', watch('TCS'), 0);
    const server = createFakeStateServer();
    server.seed('watchlist', watch('INFY'), 4);

    await migrateLocalToServer(local, createServerStore(API, server.fetchFn), ['watchlist']);

    expect(server.puts()).toHaveLength(0);
    expect(server.stored('watchlist')).toEqual({ value: watch('INFY'), version: 4 });
    expect(storage.keys()).toEqual(['finaimine:alex:watchlist']);
  });

  it('keeps the local copy when another browser saves between the read and the upload', async () => {
    const storage = new MemoryStorage();
    const local = createLocalStore('alex', storage);
    await local.put('watchlist', watch('TCS'), 0);
    const server = createFakeStateServer();
    // The GET sees an empty server, then another browser saves before our PUT lands.
    let first = true;
    server.respondWith((request) => {
      if (request.method === 'GET' && first) {
        first = false;
        const empty = new Response(JSON.stringify({ key: 'watchlist', value: null, version: 0 }), { status: 200 });
        server.saveElsewhere('watchlist', watch('INFY'));
        return empty;
      }
      return undefined;
    });

    await migrateLocalToServer(local, createServerStore(API, server.fetchFn), ['watchlist']);

    expect(server.stored('watchlist')).toEqual({ value: watch('INFY'), version: 1 });
    expect(storage.keys()).toEqual(['finaimine:alex:watchlist']);
  });

  it('does nothing for a key with no local value', async () => {
    const storage = new MemoryStorage();
    const server = createFakeStateServer();
    await migrateLocalToServer(createLocalStore('alex', storage), createServerStore(API, server.fetchFn), ['watchlist', 'prefs']);
    expect(server.requests).toHaveLength(0);
  });

  it('keeps a key whose upload fails and still migrates the others', async () => {
    const storage = new MemoryStorage();
    const local = createLocalStore('alex', storage);
    await local.put('watchlist', watch('TCS'), 0);
    await local.put('formulas', { items: [] }, 0);
    await local.put('drawings:M&M', { overlays: [] }, 0);
    const server = createFakeStateServer();
    server.respondWith((request) => {
      if (request.method === 'PUT' && request.key === 'watchlist') return new Response('{}', { status: 503 });
      if (request.method === 'GET' && request.key === 'formulas') return new Response('{}', { status: 401 });
      return undefined;
    });

    await expect(
      migrateLocalToServer(local, createServerStore(API, server.fetchFn), ['watchlist', 'formulas', 'drawings:M&M']),
    ).resolves.toBeUndefined();

    expect(server.stored('drawings:M&M').version).toBe(1);
    expect(storage.keys().sort()).toEqual(['finaimine:alex:formulas', 'finaimine:alex:watchlist']);
  });
});

describe('migration with a hung request', () => {
  it('gives up on that key after the timeout and still migrates the next one', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const storage = new MemoryStorage();
      const local = createLocalStore('alex', storage);
      await local.put('watchlist', watch('TCS'), 0);
      await local.put('drawings:M&M', { overlays: [] }, 0);
      const server = createFakeStateServer();
      const hanging: typeof fetch = (url, init) =>
        urlOf(url).endsWith('/watchlist')
          ? new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
            })
          : server.fetchFn(url, init);

      const done = migrateLocalToServer(local, createServerStore(API, hanging), ['watchlist', 'drawings:M&M']);
      await vi.advanceTimersByTimeAsync(10_000);
      await done;

      expect(server.stored('drawings:M&M').version).toBe(1);
      expect(storage.keys()).toEqual(['finaimine:alex:watchlist']);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('defaults', () => {
  it('are frozen in development, so a mutating updater fails loudly', () => {
    expect(Object.isFrozen(DEFAULTS.watchlist)).toBe(true);
    expect(Object.isFrozen(DEFAULTS.prefs.sidebar)).toBe(true);
    expect(Object.isFrozen(DEFAULTS.layouts.default.indicators[0])).toBe(true);
    expect(() => (defaultFor('drawings:TCS').overlays).push(1)).toThrow(TypeError);
    expect(() => (DEFAULTS.watchlist.items as unknown[]).push(1)).toThrow(TypeError);
  });

  it('has a default for every key, including drawings', () => {
    const keys: StateKey[] = ['watchlist', 'layouts', 'formulas', 'prefs', 'drawings:TCS'];
    for (const key of keys) expect(defaultFor(key)).toBeDefined();
    expect(defaultFor('drawings:M&M')).toEqual({ overlays: [] });
    expect(DEFAULTS.layouts.default).toMatchObject({ type: 'candles', range: '6M', interval: 'D' });
    expect(DEFAULTS.layouts.default.indicators.map((i) => [i.kind, i.pane])).toEqual([
      ['delivery_pct', 'own'],
      ['delivery_spikes', 'price'],
    ]);
  });
});
