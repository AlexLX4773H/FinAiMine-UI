import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooLargeError } from '../../data/errors';
import { createFakeStateServer } from '../../test/fakeStateServer';
import { createPrefsController } from './controller';
import type { WatchlistState } from './schema';
import { createServerStore } from './store';

const API = 'http://api.test';
const MAX_KEEPALIVE_BYTES = 64 * 1024;

const add = (id: string) => (prev: WatchlistState): WatchlistState => ({ items: [...prev.items, { kind: 'stock', id }] });
const reply = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Lets timers and the promises they start run. */
async function settle(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
}

function setup() {
  const server = createFakeStateServer();
  const controller = createPrefsController(createServerStore(API, server.fetchFn));
  return { server, controller };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => vi.useRealTimers());

describe('the server store and large saves', () => {
  it('turns a 413 into TooLargeError, not into "unreachable"', async () => {
    const server = createFakeStateServer();
    server.respondWith((r) => (r.method === 'PUT' ? reply(413) : undefined));
    const store = createServerStore(API, server.fetchFn);
    await expect(store.put('watchlist', { items: [] }, 0)).rejects.toBeInstanceOf(TooLargeError);
  });

  it('leaves keepalive off when the body is over 64 KiB, which the browser would refuse', async () => {
    const server = createFakeStateServer();
    const store = createServerStore(API, server.fetchFn);
    const big = { items: Array.from({ length: 4000 }, (_, i) => ({ kind: 'stock' as const, id: `SYMBOL-NUMBER-${i}` })) };
    expect(JSON.stringify({ value: big, version: 0 }).length).toBeGreaterThan(MAX_KEEPALIVE_BYTES);
    await store.put('watchlist', big, 0, { keepalive: true });
    expect(server.puts()[0].init.keepalive).toBeUndefined();

    await store.put('watchlist', { items: [] }, 1, { keepalive: true });
    expect(server.puts()[1].init.keepalive).toBe(true);
  });

  it('counts bytes, not characters, against the keepalive limit', async () => {
    const server = createFakeStateServer();
    const store = createServerStore(API, server.fetchFn);
    // 30 000 characters of 3 bytes each: under 64 KiB as text, over it on the wire.
    const wide = { items: [{ kind: 'stock' as const, id: '\u20AC'.repeat(30_000) }] };
    expect(JSON.stringify({ value: wide, version: 0 }).length).toBeLessThan(MAX_KEEPALIVE_BYTES);
    await store.put('watchlist', wide, 0, { keepalive: true });
    expect(server.puts()[0].init.keepalive).toBeUndefined();
  });
});

describe('a save that fails is reported', () => {
  it('has no failures while saves land', async () => {
    const { controller } = setup();
    controller.subscribe('watchlist', () => undefined);
    controller.update('watchlist', add('TCS'));
    await settle(500);
    expect(controller.failures()).toEqual([]);
  });

  it('413: reports it as too large and does not send it again by itself', async () => {
    const { server, controller } = setup();
    server.respondWith((r) => (r.method === 'PUT' ? reply(413) : undefined));
    controller.update('layouts', (prev) => ({ ...prev }));
    await settle(1000);
    expect(controller.failures()).toEqual([{ key: 'layouts', kind: 'too-large' }]);
    expect(server.puts()).toHaveLength(1);

    controller.retry(); // sending the same thing again cannot work
    await settle(60_000);
    expect(server.puts()).toHaveLength(1);

    // A page being hidden is not a retry either.
    void controller.flushAll();
    await settle(0);
    expect(server.puts()).toHaveLength(1);
  });

  it('413: a later change is tried, and when it lands the report goes', async () => {
    const { server, controller } = setup();
    let refuse = true;
    server.respondWith((r) => (r.method === 'PUT' && refuse ? reply(413) : undefined));
    controller.update('watchlist', add('TCS'));
    await settle(500);
    expect(controller.failures()).toHaveLength(1);

    refuse = false;
    controller.update('watchlist', add('INFY'));
    await settle(500);
    expect(controller.failures()).toEqual([]);
    expect(server.stored('watchlist').value).toEqual({
      items: [
        { kind: 'stock', id: 'TCS' },
        { kind: 'stock', id: 'INFY' },
      ],
    });
  });

  it('two conflicts in a row: reports the dropped change and keeps the stored value', async () => {
    const { server, controller } = setup();
    server.seed('watchlist', { items: [{ kind: 'stock', id: 'WIPRO' }] }, 4);
    server.respondWith((r) =>
      r.method === 'PUT' ? reply(409, { key: 'watchlist', value: { items: [{ kind: 'stock', id: 'WIPRO' }] }, version: 9 }) : undefined,
    );
    controller.subscribe('watchlist', () => undefined);
    await settle(0);
    controller.update('watchlist', add('TCS'));
    await settle(500);

    expect(server.puts()).toHaveLength(2);
    expect(controller.failures()).toEqual([{ key: 'watchlist', kind: 'conflict' }]);
    expect(controller.snapshot('watchlist').value).toEqual({ items: [{ kind: 'stock', id: 'WIPRO' }] });

    controller.dismiss('watchlist');
    expect(controller.failures()).toEqual([]);
    expect(controller.snapshot('watchlist').status).toBe('ready');
  });

  it('network error, then Try again lands the value that was waiting', async () => {
    const { server, controller } = setup();
    let down = true;
    const original = server.fetchFn.getMockImplementation()!;
    server.fetchFn.mockImplementation(async (input, init = {}) => {
      if (down && init.method === 'PUT') throw new TypeError('Failed to fetch');
      return original(input, init);
    });
    controller.update('watchlist', add('TCS'));
    await settle(500);
    expect(controller.failures()).toEqual([{ key: 'watchlist', kind: 'unavailable' }]);
    expect(controller.snapshot('watchlist').status).toBe('error');

    down = false;
    controller.retry();
    await settle(0);
    expect(controller.failures()).toEqual([]);
    expect(controller.snapshot('watchlist').status).toBe('ready');
    expect(server.stored('watchlist').value).toEqual({ items: [{ kind: 'stock', id: 'TCS' }] });
  });

  it('tells its listeners when the list changes, and only then', async () => {
    const { server, controller } = setup();
    const listener = vi.fn();
    controller.subscribeFailures(listener);
    server.respondWith((r) => (r.method === 'PUT' ? reply(503) : undefined));
    controller.update('watchlist', add('TCS'));
    await settle(500);
    expect(listener).toHaveBeenCalledTimes(1);
    const first = controller.failures();
    expect(controller.failures()).toBe(first); // stable between changes

    server.respondWith(null);
    controller.retry();
    await settle(0);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(controller.failures()).toEqual([]);
  });
});

describe('save: an explicit save that says whether it landed', () => {
  it('sends now, without waiting for the pause, and resolves true when it landed', async () => {
    const { server, controller } = setup();
    controller.update('layouts', (prev) => ({ ...prev }));
    const saved = controller.save('layouts');
    await settle(0);
    await expect(saved).resolves.toBe(true);
    expect(server.puts()).toHaveLength(1);
  });

  it('resolves false when it did not', async () => {
    const { server, controller } = setup();
    server.respondWith((r) => (r.method === 'PUT' ? reply(503) : undefined));
    controller.update('layouts', (prev) => ({ ...prev }));
    const saved = controller.save('layouts');
    await settle(0);
    await expect(saved).resolves.toBe(false);
  });

  it('resolves true at once when nothing is waiting', async () => {
    const { controller } = setup();
    controller.subscribe('layouts', () => undefined);
    await settle(0);
    await expect(controller.save('layouts')).resolves.toBe(true);
  });
});
