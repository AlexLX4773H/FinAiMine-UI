import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { StrictMode, useMemo, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeStateServer, type FakeStateServer } from '../../test/fakeStateServer';
import { PrefsProvider } from './PrefsProvider';
import { createPrefsController } from './controller';
import { DEFAULTS, type WatchlistState } from './schema';
import { createLocalStore, createServerStore } from './store';
import { PrefsContext, usePref, usePrefsFlush } from './usePref';

const me = vi.hoisted(() => ({ data: undefined as { username: string; role: string } | undefined }));
vi.mock('../../data/queries', () => ({ useMe: () => ({ data: me.data }) }));

const API = 'http://api.test';

const watch = (...ids: string[]): WatchlistState => ({ items: ids.map((id) => ({ kind: 'stock', id })) });
const add = (id: string) => (prev: WatchlistState): WatchlistState => ({ items: [...prev.items, { kind: 'stock', id }] });

/** Lets timers and the promises they start run, inside act so React sees the resulting renders. */
async function settle(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Holds the first request that `match` accepts until the returned function is called. */
function hold(server: FakeStateServer, match: (init: RequestInit) => boolean): () => void {
  const original = server.fetchFn.getMockImplementation()!;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let used = false;
  server.fetchFn.mockImplementation(async (input, init = {}) => {
    if (!used && match(init)) {
      used = true;
      await gate;
    }
    return original(input, init);
  });
  return release;
}

function setup(server: FakeStateServer) {
  const controller = createPrefsController(createServerStore(API, server.fetchFn));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PrefsContext.Provider value={controller}>{children}</PrefsContext.Provider>
  );
  return { controller, wrapper };
}

beforeEach(() => {
  // Only the debounce timers: the fake server answers through promises, which must keep running.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  me.data = undefined;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('usePref', () => {
  it('reports loading with defaults, then the stored value', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('TCS'), 3);
    const { wrapper } = setup(server);
    const { result } = renderHook(() => usePref('watchlist'), { wrapper });

    expect(result.current[0]).toEqual(DEFAULTS.watchlist);
    expect(result.current[2]).toBe('loading');
    await settle();
    expect(result.current[0]).toEqual(watch('TCS'));
    expect(result.current[2]).toBe('ready');
  });

  it('returns the defaults for a null value or version 0', async () => {
    const server = createFakeStateServer();
    server.seed('formulas', null, 5);
    const { wrapper } = setup(server);
    const formulas = renderHook(() => usePref('formulas'), { wrapper });
    const drawings = renderHook(() => usePref('drawings:M&M'), { wrapper });
    await settle();

    expect(formulas.result.current[0]).toEqual(DEFAULTS.formulas);
    expect(drawings.result.current[0]).toEqual({ overlays: [] });
    expect(drawings.result.current[2]).toBe('ready');
    expect(server.gets().map((r) => r.url)).toContain(`${API}/api/me/state/drawings%3AM%26M`);
  });

  it('coalesces updates within 500 ms into one put with the latest value', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 1);
    const { wrapper } = setup(server);
    const { result } = renderHook(() => usePref('watchlist'), { wrapper });
    await settle();

    act(() => result.current[1](add('A')));
    expect(result.current[0]).toEqual(watch('X', 'A')); // optimistic, nothing sent yet
    expect(result.current[2]).toBe('saving');
    await settle(300);
    act(() => result.current[1](add('B')));
    await settle(300);
    act(() => result.current[1](add('C')));
    await settle(499);
    expect(server.puts()).toHaveLength(0);

    await settle(1);
    expect(server.puts()).toHaveLength(1);
    expect(server.puts()[0].body).toEqual({ value: watch('X', 'A', 'B', 'C'), version: 1 });
    expect(server.stored('watchlist')).toEqual({ value: watch('X', 'A', 'B', 'C'), version: 2 });
    expect(result.current[0]).toEqual(watch('X', 'A', 'B', 'C'));
    expect(result.current[2]).toBe('ready');
  });

  it('waits 1 s for a chart layout, which changes in bursts, and still 500 ms for the rest', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 1);
    server.seed('layouts', DEFAULTS.layouts, 1);
    const { wrapper } = setup(server);
    const list = renderHook(() => usePref('watchlist'), { wrapper });
    const layouts = renderHook(() => usePref('layouts'), { wrapper });
    await settle();

    act(() => list.result.current[1](add('A')));
    act(() => layouts.result.current[1]((prev) => ({ ...prev, perSymbol: { ...prev.perSymbol, TCS: DEFAULTS.layouts.default } })));
    await settle(500);
    expect(server.puts().map((r) => r.url)).toEqual([`${API}/api/me/state/watchlist`]);
    await settle(499);
    expect(server.puts()).toHaveLength(1);
    await settle(1);
    expect(server.puts()).toHaveLength(2);
    expect(server.puts()[1].url).toBe(`${API}/api/me/state/layouts`);
  });

  it('waits 1 s for a stock\u2019s drawings, as for a layout', async () => {
    const server = createFakeStateServer();
    const { wrapper } = setup(server);
    const { result } = renderHook(() => usePref('drawings:RELIANCE'), { wrapper });
    await settle();
    act(() => result.current[1](() => ({ overlays: [{ name: 'segment' }] })));
    await settle(999);
    expect(server.puts()).toHaveLength(0);
    await settle(1);
    expect(server.puts()).toHaveLength(1);
    expect(server.puts()[0].url).toBe(`${API}/api/me/state/drawings%3ARELIANCE`);
    expect(server.puts()[0].body).toEqual({ value: { overlays: [{ name: 'segment' }] }, version: 0 });
  });

  it('sends a layout that is still waiting when the page is flushed, without waiting for the second', async () => {
    const server = createFakeStateServer();
    server.seed('layouts', DEFAULTS.layouts, 1);
    const { wrapper } = setup(server);
    const { result } = renderHook(() => ({ pref: usePref('layouts'), flush: usePrefsFlush() }), { wrapper });
    await settle();

    act(() => result.current.pref[1]((prev) => ({ ...prev, perSymbol: { ...prev.perSymbol, TCS: DEFAULTS.layouts.default } })));
    await settle(600);
    expect(server.puts()).toHaveLength(0);
    await act(async () => {
      await result.current.flush();
    });
    expect(server.puts()).toHaveLength(1);
    expect(server.puts()[0].init.keepalive).toBe(true);
  });

  it('re-applies the update after a 409', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch(), 1);
    const { wrapper } = setup(server);
    const { result } = renderHook(() => usePref('watchlist'), { wrapper });
    await settle();

    server.saveElsewhere('watchlist', watch('TCS')); // another tab: v2
    act(() => result.current[1](add('INFY')));
    await settle(500);

    expect(server.puts().map((r) => r.body)).toEqual([
      { value: watch('INFY'), version: 1 },
      { value: watch('TCS', 'INFY'), version: 2 },
    ]);
    expect(server.stored('watchlist')).toEqual({ value: watch('TCS', 'INFY'), version: 3 });
    expect(result.current[0]).toEqual(watch('TCS', 'INFY'));
    expect(result.current[2]).toBe('ready');
  });

  it('re-applies every coalesced update, in order, after a 409', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch(), 1);
    const { wrapper } = setup(server);
    const { result } = renderHook(() => usePref('watchlist'), { wrapper });
    await settle();

    server.saveElsewhere('watchlist', watch('TCS'));
    act(() => result.current[1](add('INFY')));
    act(() => result.current[1](add('WIPRO')));
    act(() =>
      result.current[1]((prev) => ({ items: prev.items.filter((item) => item.id !== 'INFY') })),
    );
    await settle(500);

    expect(server.puts()).toHaveLength(2);
    expect(server.stored('watchlist')).toEqual({ value: watch('TCS', 'WIPRO'), version: 3 });
    expect(result.current[0]).toEqual(watch('TCS', 'WIPRO'));
    expect(result.current[2]).toBe('ready');
  });

  it('adopts the server value and reports an error when the second put also gets a 409', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch(), 1);
    const { wrapper } = setup(server);
    const { result } = renderHook(() => usePref('watchlist'), { wrapper });
    await settle();

    // Every put finds that someone else has just saved.
    let rival = 0;
    server.respondWith((request) => {
      if (request.method === 'PUT') server.saveElsewhere('watchlist', watch(`RIVAL${++rival}`));
      return undefined;
    });
    act(() => result.current[1](add('INFY')));
    act(() => result.current[1](add('WIPRO')));
    await settle(500);

    expect(server.puts()).toHaveLength(2); // no third attempt
    expect(result.current[0]).toEqual(watch('RIVAL2'));
    expect(result.current[2]).toBe('error');

    await settle(5000);
    expect(server.puts()).toHaveLength(2);

    // The dropped updates do not come back with the next change.
    server.respondWith(null);
    act(() => result.current[1](add('TCS')));
    await settle(500);
    expect(server.stored('watchlist').value).toEqual(watch('RIVAL2', 'TCS'));
    expect(result.current[2]).toBe('ready');
  });

  describe.each([
    ['a 503', (s: FakeStateServer) => s.respondWith((r) => (r.method === 'PUT' ? new Response('{}', { status: 503 }) : undefined))],
    ['a 401', (s: FakeStateServer) => s.respondWith((r) => (r.method === 'PUT' ? new Response('{}', { status: 401 }) : undefined))],
    ['a network error', (s: FakeStateServer) => s.respondWith((r) => { if (r.method === 'PUT') throw new TypeError('Failed to fetch'); return undefined; })],
  ])('a failed put (%s)', (_name, fail) => {
    it('sets status error, keeps the value, and retries everything on the next update', async () => {
      const server = createFakeStateServer();
      server.seed('watchlist', watch('X'), 1);
      const { wrapper } = setup(server);
      const { result } = renderHook(() => usePref('watchlist'), { wrapper });
      await settle();

      fail(server);
      act(() => result.current[1](add('A')));
      await settle(500);
      expect(result.current[2]).toBe('error');
      expect(result.current[0]).toEqual(watch('X', 'A'));
      await settle(5000);
      expect(server.puts()).toHaveLength(1);

      server.respondWith(null);
      act(() => result.current[1](add('B')));
      expect(result.current[2]).toBe('saving');
      await settle(500);
      expect(server.puts()[1].body).toEqual({ value: watch('X', 'A', 'B'), version: 1 });
      expect(server.stored('watchlist')).toEqual({ value: watch('X', 'A', 'B'), version: 2 });
      expect(result.current[2]).toBe('ready');
    });
  });

  it('reports an error with defaults when the first read fails, and a later update recovers via the 409', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 4);
    server.respondWith((r) => (r.method === 'GET' ? new Response('{}', { status: 503 }) : undefined));
    const { wrapper } = setup(server);
    const { result } = renderHook(() => usePref('watchlist'), { wrapper });
    await settle();
    expect(result.current[2]).toBe('error');
    expect(result.current[0]).toEqual(DEFAULTS.watchlist);

    server.respondWith(null);
    act(() => result.current[1](add('A')));
    await settle(500);
    // The put at version 0 lost to the stored v4, so the update landed on top of what was stored.
    expect(server.stored('watchlist')).toEqual({ value: watch('X', 'A'), version: 5 });
    expect(result.current[2]).toBe('ready');
  });

  describe('readFailed', () => {
    it('is true while the first read has failed, and false again once a read works', async () => {
      const server = createFakeStateServer();
      server.seed('watchlist', watch('X'), 4);
      server.respondWith((r) => (r.method === 'GET' ? new Response('{}', { status: 503 }) : undefined));
      const { wrapper } = setup(server);
      const first = renderHook(() => usePref('watchlist'), { wrapper });
      await settle();
      expect(first.result.current[2]).toBe('error');
      expect(first.result.current[3]).toBe(true);

      // Opening the page again reads again.
      server.respondWith(null);
      const second = renderHook(() => usePref('watchlist'), { wrapper });
      await settle();
      expect(second.result.current[2]).toBe('ready');
      expect(second.result.current[3]).toBe(false);
      expect(first.result.current[3]).toBe(false);
      expect(first.result.current[0]).toEqual(watch('X'));
    });

    it('is false when a read worked and a later save failed: that error is about the save', async () => {
      const server = createFakeStateServer();
      server.seed('watchlist', watch('X'), 1);
      const { wrapper } = setup(server);
      const { result } = renderHook(() => usePref('watchlist'), { wrapper });
      await settle();
      expect(result.current[3]).toBe(false);

      server.respondWith((r) => (r.method === 'PUT' ? new Response('{}', { status: 503 }) : undefined));
      act(() => result.current[1](add('A')));
      await settle(500);
      expect(result.current[2]).toBe('error');
      expect(result.current[3]).toBe(false);
    });

    it('is false once a save lands on the stored value after a read that failed', async () => {
      const server = createFakeStateServer();
      server.seed('watchlist', watch('X'), 4);
      server.respondWith((r) => (r.method === 'GET' ? new Response('{}', { status: 503 }) : undefined));
      const { wrapper } = setup(server);
      const { result } = renderHook(() => usePref('watchlist'), { wrapper });
      await settle();
      expect(result.current[3]).toBe(true);

      server.respondWith(null);
      act(() => result.current[1](add('A')));
      await settle(500);
      expect(result.current[2]).toBe('ready');
      expect(result.current[3]).toBe(false);
    });

    it('is false when there is nothing to read from: no user yet, or loading', () => {
      const { result } = renderHook(() => usePref('watchlist'));
      expect(result.current[2]).toBe('loading');
      expect(result.current[3]).toBe(false);
    });
  });

  it('keeps an update made while the first read is still in flight', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 1);
    const original = server.fetchFn.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.fetchFn.mockImplementationOnce(async (input, init) => {
      await gate;
      return original(input, init);
    });
    const { wrapper } = setup(server);
    const { result } = renderHook(() => usePref('watchlist'), { wrapper });
    await settle();

    act(() => result.current[1](add('A')));
    expect(result.current[2]).toBe('loading');
    await settle(600); // the debounce fires while the read is pending: nothing may be sent yet
    expect(server.puts()).toHaveLength(0);

    release();
    await settle();
    expect(result.current[0]).toEqual(watch('X', 'A'));
    expect(server.puts()[0].body).toEqual({ value: watch('X', 'A'), version: 1 });
    expect(result.current[2]).toBe('ready');
  });

  it('sends an update made during a put as a second put after the first returns', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 1);
    const { wrapper } = setup(server);
    const { result } = renderHook(() => usePref('watchlist'), { wrapper });
    await settle();

    const original = server.fetchFn.getMockImplementation()!;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.fetchFn.mockImplementationOnce(async (input, init) => {
      await gate;
      return original(input, init);
    });
    act(() => result.current[1](add('A')));
    await settle(500); // put 1 is in flight
    act(() => result.current[1](add('B')));
    await settle(500); // its debounce fires while put 1 is still out
    expect(server.fetchFn).toHaveBeenCalledTimes(2); // the read and put 1; put 2 waits

    release();
    await settle();
    expect(server.puts().map((r) => r.body)).toEqual([
      { value: watch('X', 'A'), version: 1 },
      { value: watch('X', 'A', 'B'), version: 2 },
    ]);
    expect(server.stored('watchlist')).toEqual({ value: watch('X', 'A', 'B'), version: 3 });
    expect(result.current[2]).toBe('ready');
  });

  it('shares one copy between hooks on the same key', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 1);
    const { wrapper } = setup(server);
    const { result } = renderHook(() => ({ a: usePref('watchlist'), b: usePref('watchlist') }), { wrapper });
    await settle();

    act(() => result.current.a[1](add('A')));
    expect(result.current.b[0]).toEqual(watch('X', 'A'));
    act(() => result.current.b[1](add('B')));
    await settle(500);

    expect(server.gets()).toHaveLength(1);
    expect(server.puts()).toHaveLength(1);
    expect(server.stored('watchlist').value).toEqual(watch('X', 'A', 'B'));
    expect(result.current.a[2]).toBe('ready');
  });

  it('flushAll sends what is waiting for the debounce', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 1);
    const { wrapper, controller } = setup(server);
    const { result } = renderHook(() => usePref('watchlist'), { wrapper });
    await settle();

    act(() => result.current[1](add('A')));
    await act(async () => {
      // Not awaited: the flush settles only once the timers below run.
      void controller.flushAll();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(server.stored('watchlist').value).toEqual(watch('X', 'A'));
    await settle(500);
    expect(server.puts()).toHaveLength(1);
  });

  it('flushAll sends the waiting value at once, with keepalive, and resolves when it has landed', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 1);
    const { wrapper } = setup(server);
    const { result } = renderHook(() => ({ pref: usePref('watchlist'), flush: usePrefsFlush() }), { wrapper });
    await settle();

    act(() => result.current.pref[1](add('A')));
    await act(async () => {
      await result.current.flush(); // no timer advanced: it does not wait for the 500 ms
    });
    expect(server.stored('watchlist')).toEqual({ value: watch('X', 'A'), version: 2 });
    expect(server.puts()[0].init.keepalive).toBe(true);
    expect(result.current.pref[2]).toBe('ready');
    await settle(1000);
    expect(server.puts()).toHaveLength(1);
  });

  it('flushAll waits for a put in flight and sends what was queued behind it', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 1);
    const { wrapper } = setup(server);
    const { result } = renderHook(() => ({ pref: usePref('watchlist'), flush: usePrefsFlush() }), { wrapper });
    await settle();

    const release = hold(server, (init) => init.method === 'PUT');
    act(() => result.current.pref[1](add('A')));
    await settle(500); // put 1 is out
    act(() => result.current.pref[1](add('B')));

    let done = false;
    const flushed = result.current.flush().then(() => (done = true));
    await settle(0);
    expect(done).toBe(false);

    release();
    await act(async () => {
      await flushed;
    });
    expect(server.stored('watchlist')).toEqual({ value: watch('X', 'A', 'B'), version: 3 });
    expect(server.puts()[1].init.keepalive).toBe(true);
    expect(result.current.pref[2]).toBe('ready');
  });

  it('reads again when a hook subscribes to a key whose first read failed, and only then', async () => {
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 2);
    server.respondWith((r) => (r.method === 'GET' ? new Response('{}', { status: 503 }) : undefined));
    const { wrapper } = setup(server);
    const first = renderHook(() => usePref('watchlist'), { wrapper });
    await settle();
    expect(first.result.current[2]).toBe('error');
    await settle(5000);
    expect(server.gets()).toHaveLength(1); // no retry loop

    server.respondWith(null);
    first.unmount();
    const second = renderHook(() => usePref('watchlist'), { wrapper });
    await settle();
    expect(server.gets()).toHaveLength(2);
    expect(second.result.current[0]).toEqual(watch('X'));
    expect(second.result.current[2]).toBe('ready');
  });

  it('stays loading and ignores updates without a provider', async () => {
    const server = createFakeStateServer();
    const { result } = renderHook(() => usePref('prefs'));
    act(() => result.current[1]((prev) => ({ ...prev, explanations: false })));
    await settle(1000);

    expect(result.current[0]).toEqual(DEFAULTS.prefs);
    expect(result.current[2]).toBe('loading');
    expect(server.requests).toHaveLength(0);
  });
});

describe('PrefsProvider', () => {
  function providerWrapper(props: { mode: 'local' | 'server'; storage: Storage; server?: FakeStateServer }) {
    return function TestProvider({ children }: { children: ReactNode }) {
      const identity = me.data;
      const client = useMemo(() => {
        const queries = new QueryClient();
        if (identity) queries.setQueryData(['me'], identity);
        return queries;
      }, [identity]);
      return (
        <QueryClientProvider client={client}>
          <PrefsProvider mode={props.mode} apiUrl={API} fetchFn={props.server?.fetchFn} storage={props.storage}>
            {children}
          </PrefsProvider>
        </QueryClientProvider>
      );
    };
  }

  it('local mode: loading until the user is known, then saves under that user', async () => {
    const storage = window.localStorage;
    storage.clear();
    const { result, rerender } = renderHook(() => usePref('watchlist'), {
      wrapper: providerWrapper({ mode: 'local', storage }),
    });
    await settle();
    expect(result.current[2]).toBe('loading');

    me.data = { username: 'alex', role: 'reader' };
    rerender();
    await settle();
    expect(result.current[2]).toBe('ready');

    act(() => result.current[1](add('TCS')));
    await settle(500);
    expect(JSON.parse(storage.getItem('finaimine:alex:watchlist') ?? '{}')).toEqual({
      schema: 1,
      version: 1,
      value: watch('TCS'),
    });
    storage.clear();
  });

  it('server mode: moves this user\'s local state once, then reads from the server', async () => {
    const storage = window.localStorage;
    storage.clear();
    const alex = createLocalStore('alex', storage);
    await alex.put('watchlist', watch('TCS'), 0);
    await alex.put('drawings:M&M', { overlays: [{ name: 'line' }] }, 0);
    await createLocalStore('sam', storage).put('watchlist', watch('WIPRO'), 0);
    const server = createFakeStateServer();

    me.data = { username: 'alex', role: 'reader' };
    const { result, rerender } = renderHook(
      () => ({ list: usePref('watchlist'), drawings: usePref('drawings:M&M') }),
      { wrapper: providerWrapper({ mode: 'server', storage, server }) },
    );
    await settle();

    expect(result.current.list[0]).toEqual(watch('TCS'));
    expect(result.current.drawings[0]).toEqual({ overlays: [{ name: 'line' }] });
    expect(result.current.list[2]).toBe('ready');
    // Uploads happen before the hooks read, and only for Alex's keys.
    const order = server.requests.map((r) => `${r.method} ${r.key}`);
    expect(order.indexOf('PUT watchlist')).toBeLessThan(order.lastIndexOf('GET watchlist'));
    expect(order[order.length - 1]).toMatch(/^GET /);
    expect(server.puts().map((r) => r.key).sort()).toEqual(['drawings:M&M', 'watchlist']);
    expect(Object.keys(storage).sort()).toEqual(['finaimine:sam:watchlist']);

    const before = server.requests.length;
    rerender();
    await settle();
    expect(server.requests.length).toBe(before);
    storage.clear();
  });

  it('server mode: a failed move still lets the hooks start and keeps local data', async () => {
    const storage = window.localStorage;
    storage.clear();
    await createLocalStore('alex', storage).put('watchlist', watch('TCS'), 0);
    const server = createFakeStateServer();
    server.respondWith(() => new Response('{}', { status: 503 }));

    me.data = { username: 'alex', role: 'reader' };
    const { result } = renderHook(() => usePref('watchlist'), {
      wrapper: providerWrapper({ mode: 'server', storage, server }),
    });
    await settle();

    expect(result.current[2]).toBe('error');
    expect(result.current[0]).toEqual(DEFAULTS.watchlist);
    expect(storage.getItem('finaimine:alex:watchlist')).not.toBeNull();
    storage.clear();
  });
  it('does not send one user\'s waiting change after the user switches, and shows the new user\'s state', async () => {
    const storage = window.localStorage;
    storage.clear();
    const server = createFakeStateServer();
    server.seed('watchlist', watch('B-OWN'), 3);
    me.data = { username: 'ann', role: 'reader' };
    const { result, rerender } = renderHook(() => usePref('watchlist'), {
      wrapper: providerWrapper({ mode: 'server', storage, server }),
    });
    await settle();
    act(() => result.current[1](add('ANN-ONLY')));
    expect(result.current[2]).toBe('saving');

    me.data = { username: 'bob', role: 'reader' };
    rerender();
    await settle(5000);

    expect(server.puts()).toHaveLength(0);
    expect(result.current[0]).toEqual(watch('B-OWN'));
    expect(result.current[2]).toBe('ready');
  });

  it('ignores the answer to a put that was in flight when the user switched, and starts no retry', async () => {
    const storage = window.localStorage;
    storage.clear();
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 1);
    me.data = { username: 'ann', role: 'reader' };
    const { result, rerender } = renderHook(() => usePref('watchlist'), {
      wrapper: providerWrapper({ mode: 'server', storage, server }),
    });
    await settle();

    const release = hold(server, (init) => init.method === 'PUT');
    act(() => result.current[1](add('ANN-1')));
    await settle(500); // put 1 is out
    act(() => result.current[1](add('ANN-2')));
    await settle(500); // queued behind it
    server.saveElsewhere('watchlist', watch('Z')); // so put 1 will come back as a 409

    me.data = { username: 'bob', role: 'reader' };
    rerender();
    release();
    await settle(5000);

    expect(server.puts()).toHaveLength(1); // neither the queued update nor the 409 retry was sent
    expect(server.stored('watchlist')).toEqual({ value: watch('Z'), version: 2 });
    expect(result.current[0]).toEqual(watch('Z'));
    expect(result.current[2]).toBe('ready');
  });

  it('keeps each local user\'s own values when the user switches in local mode', async () => {
    const storage = window.localStorage;
    storage.clear();
    await createLocalStore('bob', storage).put('watchlist', watch('B-OWN'), 0);
    me.data = { username: 'ann', role: 'reader' };
    const { result, rerender } = renderHook(() => usePref('watchlist'), {
      wrapper: providerWrapper({ mode: 'local', storage }),
    });
    await settle();
    expect(result.current[0]).toEqual(DEFAULTS.watchlist);
    act(() => result.current[1](add('ANN-ONLY')));

    me.data = { username: 'bob', role: 'reader' };
    rerender();
    await settle(1000);

    expect(result.current[0]).toEqual(watch('B-OWN'));
    expect(storage.getItem('finaimine:ann:watchlist')).toBeNull();
    expect(JSON.parse(storage.getItem('finaimine:bob:watchlist') ?? '{}').value).toEqual(watch('B-OWN'));
    storage.clear();
  });

  it('a slow migration for the previous user does not stall the current one', async () => {
    const storage = window.localStorage;
    storage.clear();
    await createLocalStore('ann', storage).put('watchlist', watch('ANN'), 0);
    const server = createFakeStateServer();
    server.seed('watchlist', watch('B-OWN'), 2);
    const release = hold(server, () => true); // Ann's migration read

    me.data = { username: 'ann', role: 'reader' };
    const { result, rerender } = renderHook(() => usePref('watchlist'), {
      wrapper: providerWrapper({ mode: 'server', storage, server }),
    });
    await settle();
    expect(result.current[2]).toBe('loading');

    me.data = { username: 'bob', role: 'reader' };
    rerender();
    await settle();
    expect(result.current[2]).toBe('ready');
    expect(result.current[0]).toEqual(watch('B-OWN'));

    release(); // Ann's migration finishes now
    await settle();
    expect(result.current[2]).toBe('ready');
    expect(result.current[0]).toEqual(watch('B-OWN'));
    storage.clear();
  });

  it('migrates again at the next sign-in', async () => {
    const storage = window.localStorage;
    storage.clear();
    const server = createFakeStateServer();
    const local = createLocalStore('ann', storage);
    await local.put('watchlist', watch('FIRST'), 0);
    me.data = { username: 'ann', role: 'reader' };
    const { rerender } = renderHook(() => usePref('watchlist'), {
      wrapper: providerWrapper({ mode: 'server', storage, server }),
    });
    await settle();
    expect(server.stored('watchlist').value).toEqual(watch('FIRST'));

    me.data = undefined; // signed out
    rerender();
    await settle();
    await local.put('drawings:TCS', { overlays: [1] }, 0);
    me.data = { username: 'ann', role: 'reader' };
    rerender();
    await settle();

    expect(server.stored('drawings:TCS')).toEqual({ value: { overlays: [1] }, version: 1 });
    storage.clear();
  });

  it('flushes on pagehide and when the page is hidden, with keepalive, and stops listening on unmount', async () => {
    const storage = window.localStorage;
    storage.clear();
    const server = createFakeStateServer();
    server.seed('watchlist', watch('X'), 1);
    me.data = { username: 'ann', role: 'reader' };
    const { result, unmount } = renderHook(() => usePref('watchlist'), {
      wrapper: providerWrapper({ mode: 'server', storage, server }),
    });
    await settle();

    const visibility = (state: string) =>
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    try {
      // Becoming visible is not an exit.
      act(() => result.current[1](add('A')));
      visibility('visible');
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(server.puts()).toHaveLength(0);

      visibility('hidden');
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(server.puts()).toHaveLength(1);
      expect(server.puts()[0].init.keepalive).toBe(true);
      expect(server.puts()[0].body).toEqual({ value: watch('X', 'A'), version: 1 });

      act(() => result.current[1](add('B')));
      await act(async () => {
        window.dispatchEvent(new Event('pagehide'));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(server.puts()).toHaveLength(2);
      expect(server.puts()[1].init.keepalive).toBe(true);
      expect(server.stored('watchlist').value).toEqual(watch('X', 'A', 'B'));

      const removedFromWindow = vi.spyOn(window, 'removeEventListener');
      const removedFromDocument = vi.spyOn(document, 'removeEventListener');
      unmount();
      expect(removedFromWindow).toHaveBeenCalledWith('pagehide', expect.any(Function), true);
      expect(removedFromDocument).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    } finally {
      Reflect.deleteProperty(document, 'visibilityState');
      vi.restoreAllMocks();
      storage.clear();
    }
  });

  describe('under StrictMode', () => {
    const strict = (props: Parameters<typeof providerWrapper>[0]) => {
      const Inner = providerWrapper(props);
      return ({ children }: { children: ReactNode }) => (
        <StrictMode>
          <Inner>{children}</Inner>
        </StrictMode>
      );
    };

    it('local mode still saves after the double effect', async () => {
      const storage = window.localStorage;
      storage.clear();
      me.data = { username: 'ann', role: 'reader' };
      const { result } = renderHook(() => usePref('watchlist'), { wrapper: strict({ mode: 'local', storage }) });
      await settle();
      expect(result.current[2]).toBe('ready');

      act(() => result.current[1](add('TCS')));
      await settle(500);
      expect(JSON.parse(storage.getItem('finaimine:ann:watchlist') ?? '{}').value).toEqual(watch('TCS'));
      expect(result.current[2]).toBe('ready');
      storage.clear();
    });

    it('server mode migrates once, reads, and still saves after the double effect', async () => {
      const storage = window.localStorage;
      storage.clear();
      await createLocalStore('ann', storage).put('watchlist', watch('TCS'), 0);
      const server = createFakeStateServer();
      me.data = { username: 'ann', role: 'reader' };
      const { result } = renderHook(() => usePref('watchlist'), { wrapper: strict({ mode: 'server', storage, server }) });
      await settle();

      expect(result.current[0]).toEqual(watch('TCS'));
      expect(result.current[2]).toBe('ready');
      expect(server.puts()).toHaveLength(1); // the migration, not twice

      act(() => result.current[1](add('INFY')));
      await settle(500);
      expect(server.stored('watchlist')).toEqual({ value: watch('TCS', 'INFY'), version: 2 });
      expect(result.current[2]).toBe('ready');
      storage.clear();
    });
  });
});
