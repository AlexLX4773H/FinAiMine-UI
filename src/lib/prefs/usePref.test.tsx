import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeStateServer, type FakeStateServer } from '../../test/fakeStateServer';
import { PrefsProvider } from './PrefsProvider';
import { createPrefsController } from './controller';
import { DEFAULTS, type WatchlistState } from './schema';
import { createLocalStore, createServerStore } from './store';
import { PrefsContext, usePref } from './usePref';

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
      controller.flushAll();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(server.stored('watchlist').value).toEqual(watch('X', 'A'));
    await settle(500);
    expect(server.puts()).toHaveLength(1);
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
    return ({ children }: { children: ReactNode }) => (
      <PrefsProvider mode={props.mode} apiUrl={API} fetchFn={props.server?.fetchFn} storage={props.storage}>
        {children}
      </PrefsProvider>
    );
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
});
