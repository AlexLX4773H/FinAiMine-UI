import {
  AccountChangedError,
  AuthError,
  ConflictError,
  TooLargeError,
  UnavailableError,
  UsAccessDeniedError,
} from '../../data/errors';
import { EXPECTED_ACCOUNT_HEADER, EXPECTED_USER_HEADER, readDetail, UI_SESSION_SCOPE_HEADER } from '../../data/http';
import { US_ACCESS_DENIED_MESSAGE } from '../../data/session';
import {
  FIXED_KEYS,
  isDrawingsKey,
  isStateKey,
  isUsKey,
  SCHEMA_VERSION,
  US_FIXED_KEYS,
  type StateKey,
  type StateValue,
} from './schema';

export interface PutOptions {
  /** The put must outlive the page (a flush as the tab closes). Only the server store has a request to keep alive, and only when the body is small enough for the browser to allow it. */
  keepalive?: boolean;
}

export interface PrefsStore {
  /** `version` 0 and `value` null mean nothing has been saved. */
  get<K extends StateKey>(key: K): Promise<{ value: StateValue<K> | null; version: number }>;
  /** Resolves with the new version. Throws `ConflictError` (the stored value and version) when `version` is stale. */
  put<K extends StateKey>(key: K, value: StateValue<K>, version: number, options?: PutOptions): Promise<number>;
}

export interface LocalStore extends PrefsStore {
  remove(key: StateKey): void;
}

// ---- local ----------------------------------------------------------------------------------------------------

const localPrefix = (username: string) => `finaimine:${username}:`;

interface Envelope {
  schema: number;
  version: number;
  value: unknown;
}

function readEnvelope(raw: string | null): { value: unknown; version: number } {
  const empty = { value: null, version: 0 };
  if (raw === null) return empty;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return empty;
    const envelope = parsed as Partial<Envelope>;
    if (envelope.schema !== SCHEMA_VERSION) return empty;
    if (typeof envelope.version !== 'number' || !Number.isInteger(envelope.version) || envelope.version < 0) return empty;
    if (!('value' in envelope)) return empty;
    return { value: envelope.value ?? null, version: envelope.version };
  } catch {
    return empty;
  }
}

/** `localStorage` under `finaimine:<username>:<key>`. Anything unreadable reads as empty, and the next save overwrites it. */
export function createLocalStore(username: string, storage: Storage = localStorage): LocalStore {
  const storageKey = (key: StateKey) => `${localPrefix(username)}${key}`;

  function read(key: StateKey): { value: unknown; version: number } {
    try {
      return readEnvelope(storage.getItem(storageKey(key)));
    } catch {
      return { value: null, version: 0 };
    }
  }

  return {
    async get<K extends StateKey>(key: K) {
      const stored = read(key);
      return { value: stored.value as StateValue<K> | null, version: stored.version };
    },

    async put<K extends StateKey>(key: K, value: StateValue<K>, version: number) {
      const stored = read(key);
      if (stored.version !== version) throw new ConflictError(stored.value, stored.version);
      const next = stored.version + 1;
      const envelope: Envelope = { schema: SCHEMA_VERSION, version: next, value };
      try {
        storage.setItem(storageKey(key), JSON.stringify(envelope));
      } catch (cause) {
        throw new UnavailableError("Can't save in this browser right now.", null, cause);
      }
      return next;
    },

    remove(key) {
      try {
        storage.removeItem(storageKey(key));
      } catch {
        // Nothing to clean up if the storage can't be written; the next sign-in tries again.
      }
    },
  };
}

/** The `us:` keys to carry to the server for one user: fixed US keys plus every `us:drawings:*` key in local storage. */
export function listUsLocalMigrationKeys(username: string, storage: Storage = localStorage): StateKey[] {
  const prefix = localPrefix(username);
  const drawings: StateKey[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (name === null || !name.startsWith(prefix)) continue;
      const key = name.slice(prefix.length);
      if (isStateKey(key) && isUsKey(key) && isDrawingsKey(key)) drawings.push(key);
    }
  } catch {
    // Unreadable storage: migrate the fixed US keys only.
  }
  return [...US_FIXED_KEYS, ...drawings];
}

/**
 * The keys to carry to the server for one user: the fixed keys, plus every `drawings:*` key this user has in
 * local storage. Other users' keys, and anything that isn't a valid state key, are never listed.
 * `us:` keys are excluded unless `includeUs` is true.
 */
export function listLocalMigrationKeys(username: string, storage: Storage = localStorage, includeUs = false): StateKey[] {
  const prefix = localPrefix(username);
  const drawings: StateKey[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const name = storage.key(i);
      if (name === null || !name.startsWith(prefix)) continue;
      const key = name.slice(prefix.length);
      if (isStateKey(key) && !isUsKey(key) && isDrawingsKey(key)) drawings.push(key);
    }
  } catch {
    // Unreadable storage: migrate the fixed keys only (each read is guarded in the store).
  }
  const base = [...FIXED_KEYS, ...drawings];
  return includeUs ? [...base, ...listUsLocalMigrationKeys(username, storage)] : base;
}

// ---- server ---------------------------------------------------------------------------------------------------

const REQUEST_TIMEOUT_MS = 10_000;

/** A browser refuses a keepalive request whose body is over 64 KiB (the whole fetch fails), so a larger one is sent as a plain request. */
const KEEPALIVE_LIMIT_BYTES = 64 * 1024;
const encoder = new TextEncoder();

/** `/api/me/state/{key}`. 401 is `AuthError`, 409 is `ConflictError`, 412 is `AccountChangedError`, 413 is `TooLargeError`; a network failure or anything else is `UnavailableError`. */
export function createServerStore(apiUrl: string, fetchFn: typeof fetch = fetch, expectedUser?: string, expectedAccount?: string): PrefsStore {
  const root = apiUrl.replace(/\/+$/, '');
  const expectedHeaders: Record<string, string> = expectedUser ? { [EXPECTED_USER_HEADER]: expectedUser } : {};

  if (expectedAccount) expectedHeaders[EXPECTED_ACCOUNT_HEADER] = expectedAccount;

  // A request that never answers would leave the key "loading" for good; after this it counts as unreachable.
  async function request(key: StateKey, init: RequestInit): Promise<Response> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetchFn(`${root}/api/me/state/${encodeURIComponent(key)}`, {
        credentials: 'include',
        ...init,
        signal: abort.signal,
      });
    } catch (cause) {
      throw new UnavailableError(undefined, null, cause);
    } finally {
      clearTimeout(timer);
    }
  }

  async function readBody(res: Response): Promise<Record<string, unknown>> {
    let body: unknown;
    try {
      body = await res.json();
    } catch (cause) {
      throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status, cause);
    }
    if (typeof body !== 'object' || body === null) {
      throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
    }
    return body as Record<string, unknown>;
  }

  function versionOf(body: Record<string, unknown>, status: number): number {
    if (typeof body.version !== 'number') throw new UnavailableError('FinAiMine sent an unreadable answer.', status);
    return body.version;
  }

  return {
    async get<K extends StateKey>(key: K) {
      const res = await request(key, {
        headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui', ...expectedHeaders },
      });
      if (res.status === 401) throw new AuthError();
      if (res.status === 403 && isUsKey(key)) {
        const detail = await readDetail(res);
        throw new UsAccessDeniedError(detail ?? US_ACCESS_DENIED_MESSAGE);
      }
      if (res.status === 412) throw new AccountChangedError();
      if (!res.ok) throw new UnavailableError(undefined, res.status);
      const body = await readBody(res);
      return { value: (body.value ?? null) as StateValue<K> | null, version: versionOf(body, res.status) };
    },

    async put<K extends StateKey>(key: K, value: StateValue<K>, version: number, options?: PutOptions) {
      // The backend only accepts a JSON content type on writes (its CSRF guard).
      const body = JSON.stringify({ value, version });
      const keepalive = options?.keepalive === true && encoder.encode(body).length <= KEEPALIVE_LIMIT_BYTES;
      const res = await request(key, {
        method: 'PUT',
        ...(keepalive ? { keepalive: true } : {}),
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          [UI_SESSION_SCOPE_HEADER]: 'ui',
          ...expectedHeaders,
        },
        body,
      });
      if (res.status === 401) throw new AuthError();
      if (res.status === 403 && isUsKey(key)) {
        const detail = await readDetail(res);
        throw new UsAccessDeniedError(detail ?? US_ACCESS_DENIED_MESSAGE);
      }
      if (res.status === 412) throw new AccountChangedError();
      if (res.status === 413) throw new TooLargeError();
      if (res.status === 409) {
        const body = await readBody(res);
        throw new ConflictError(body.value ?? null, versionOf(body, res.status));
      }
      if (!res.ok) throw new UnavailableError(undefined, res.status);
      return versionOf(await readBody(res), res.status);
    },
  };
}

// ---- migration ------------------------------------------------------------------------------------------------

/**
 * Moves one user's local state to the server. Per key: when local has a value and the server has nothing, upload it,
 * and remove the local key only once the upload succeeded. Local data the server did not receive is never deleted:
 * when the server already has state it wins for display and the local copy stays; when a read or upload fails
 * (server down, signed out, another browser saved first) the local copy stays and the next key is tried.
 * This never throws.
 */
export async function migrateLocalToServer(
  local: LocalStore,
  server: PrefsStore,
  keys: StateKey[],
  isCancelled: () => boolean = () => false,
  onUsAccessDenied?: () => void,
  onSessionError?: (error: AuthError | AccountChangedError) => void,
): Promise<'complete' | 'retry'> {
  let outcome: 'complete' | 'retry' = 'complete';
  let skipUs = false;
  for (const key of keys) {
    if (isCancelled()) return 'retry';
    if (skipUs && isUsKey(key)) continue;
    try {
      const mine = await local.get(key);
      if (isCancelled() || mine.value === null) continue;
      const theirs = await server.get(key);
      if (isCancelled() || theirs.version !== 0) continue;
      await server.put(key, mine.value, 0);
      if (isCancelled()) return 'retry';
      local.remove(key);
    } catch (error) {
      if (isCancelled()) return 'retry';
      if (onSessionError && (error instanceof AuthError || error instanceof AccountChangedError)) {
        onSessionError(error);
        return 'retry';
      }
      outcome = 'retry';
      if (error instanceof UsAccessDeniedError) {
        skipUs = true;
        onUsAccessDenied?.();
      }
      // Keep the local copy; the next sign-in tries again.
    }
  }
  return isCancelled() ? 'retry' : outcome;
}
