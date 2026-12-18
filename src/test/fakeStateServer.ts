import { vi } from 'vitest';
import { urlOf } from './urlOf';

export interface RecordedRequest {
  method: string;
  url: string;
  key: string;
  init: RequestInit;
  body: unknown;
}

type Override = (request: RecordedRequest) => Response | undefined;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/**
 * An in-memory `/api/me/state/{key}` that behaves as the contract says: versions count up from 0,
 * a PUT with a stale version gets 409 with the stored state. `override` answers instead of the store.
 */
export function createFakeStateServer() {
  const state = new Map<string, { value: unknown; version: number }>();
  const requests: RecordedRequest[] = [];
  let override: Override | null = null;

  const fetchFn = vi.fn<typeof fetch>(async (input, init = {}) => {
    const url = urlOf(input);
    const key = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '');
    const method = init.method ?? 'GET';
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    const request: RecordedRequest = { method, url, key, init, body };
    requests.push(request);

    const forced = override?.(request);
    if (forced) return forced;

    const stored = state.get(key) ?? { value: null, version: 0 };
    if (method === 'GET') return json({ key, ...stored });
    const sent = body as { value: unknown; version: number };
    if (sent.version !== stored.version) return json({ key, ...stored }, 409);
    const next = { value: sent.value, version: stored.version + 1 };
    state.set(key, next);
    return json({ key, version: next.version });
  });

  return {
    fetchFn,
    requests,
    puts: () => requests.filter((r) => r.method === 'PUT'),
    gets: () => requests.filter((r) => r.method === 'GET'),
    /** Someone else (another tab) saves: the stored version goes up by one. */
    saveElsewhere(key: string, value: unknown) {
      const version = (state.get(key)?.version ?? 0) + 1;
      state.set(key, { value, version });
    },
    stored: (key: string) => state.get(key) ?? { value: null, version: 0 },
    seed(key: string, value: unknown, version = 1) {
      state.set(key, { value, version });
    },
    respondWith(fn: Override | null) {
      override = fn;
    },
  };
}

export type FakeStateServer = ReturnType<typeof createFakeStateServer>;
