import type { QueryClient } from '@tanstack/react-query';
import type { CountryId } from '../app/country/country';
import { DataLoadingError } from './errors';

export const DATA_LOADING_MAX_MS = 3 * 60 * 1000;

export interface DataLoadingTracker {
  shouldRetry(error: DataLoadingError, now?: number): boolean;
  isLoading(country: CountryId): boolean;
  subscribe(this: void, listener: () => void): () => void;
}

const trackers = new WeakMap<QueryClient, DataLoadingTracker>();

/**
 * Tracks queries currently waiting on FinAiMine-Data's startup `code: "data_loading"` 503 response.
 * Keeps a per-country 3-minute cap counted from the first such answer, cancels retries immediately
 * when the last observer leaves the query (navigating away or switching country), and publishes a
 * boolean per country so the UI announces the calm loading line once.
 */
function createTracker(client: QueryClient): DataLoadingTracker {
  const activeByCountry: Record<CountryId, Set<string>> = { in: new Set(), us: new Set() };
  const countryByHash = new Map<string, CountryId>();
  const firstSeenByCountry = new Map<CountryId, number>();
  const listeners = new Set<() => void>();
  let snapshot: Record<CountryId, boolean> = { in: false, us: false };

  function publish() {
    const nextIn = activeByCountry.in.size > 0;
    const nextUs = activeByCountry.us.size > 0;
    if (snapshot.in === nextIn && snapshot.us === nextUs) return;
    snapshot = { in: nextIn, us: nextUs };
    listeners.forEach((listener) => listener());
  }

  function clearHash(hash: string) {
    const country = countryByHash.get(hash);
    if (!country) return;
    countryByHash.delete(hash);
    activeByCountry[country].delete(hash);
    if (activeByCountry[country].size === 0) {
      firstSeenByCountry.delete(country);
    }
    publish();
  }

  /** shouldRetry starts a country's clock. With no query waiting any more it must not run on into a later restart. */
  function stopIdleClock(error: unknown) {
    if (error instanceof DataLoadingError && activeByCountry[error.country].size === 0) {
      firstSeenByCountry.delete(error.country);
    }
  }

  client.getQueryCache().subscribe((event) => {
    if (event.type === 'updated') {
      const hash = event.query.queryHash;
      const action = event.action;
      if (action.type === 'failed' && action.error instanceof DataLoadingError) {
        if (event.query.getObserversCount() === 0) {
          clearHash(hash);
          stopIdleClock(action.error);
          void event.query.cancel({ revert: true });
          return;
        }
        const country = action.error.country;
        const prev = countryByHash.get(hash);
        if (prev && prev !== country) activeByCountry[prev].delete(hash);
        countryByHash.set(hash, country);
        activeByCountry[country].add(hash);
        publish();
        return;
      }
      if (action.type === 'success' || action.type === 'error') {
        clearHash(hash);
      }
      if (action.type === 'error') stopIdleClock(action.error);
      return;
    }
    if (event.type === 'observerRemoved') {
      const hash = event.query.queryHash;
      if (event.query.getObserversCount() === 0) {
        const wasLoading =
          countryByHash.has(hash) || event.query.state.fetchFailureReason instanceof DataLoadingError;
        if (wasLoading) {
          clearHash(hash);
          void event.query.cancel({ revert: true });
        }
      }
      return;
    }
    if (event.type === 'removed') {
      clearHash(event.query.queryHash);
    }
  });

  return {
    shouldRetry(error, now = Date.now()) {
      const startedAt = firstSeenByCountry.get(error.country);
      if (startedAt === undefined) {
        firstSeenByCountry.set(error.country, now);
        return error.retryAfterMs <= DATA_LOADING_MAX_MS;
      }
      const elapsed = now - startedAt;
      return elapsed < DATA_LOADING_MAX_MS && elapsed + error.retryAfterMs <= DATA_LOADING_MAX_MS;
    },
    isLoading(country) {
      return snapshot[country];
    },
    subscribe(this: void, listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function getDataLoadingTracker(client: QueryClient): DataLoadingTracker {
  let tracker = trackers.get(client);
  if (!tracker) {
    tracker = createTracker(client);
    trackers.set(client, tracker);
  }
  return tracker;
}
