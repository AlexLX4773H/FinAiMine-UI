import { useCallback, useMemo } from 'react';
import type { WatchItem, WatchlistState } from '../../lib/prefs/schema';
import { usePref, type PrefStatus } from '../../lib/prefs/usePref';

export interface Watchlist {
  /** The saved items in order, without the Nifty 50 (the panel pins that itself). */
  items: WatchItem[];
  /** The saved list is still being read, so `items` is not yet the user's. */
  status: PrefStatus;
  has(kind: WatchItem['kind'], id: string): boolean;
  /** Adds the item at the end, or does nothing if it is there already. */
  add(kind: WatchItem['kind'], id: string): void;
  /** Adds the item if it is missing, removes it if it is there. */
  toggle(kind: WatchItem['kind'], id: string): void;
  /** Moves the item at `index` by `delta` places, stopping at either end. An index outside the list does nothing. */
  move(index: number, delta: number): void;
  /** Removes the item, or does nothing if it is not there. */
  remove(kind: WatchItem['kind'], id: string): void;
}

const same = (a: WatchItem, b: WatchItem) => a.kind === b.kind && a.id === b.id;

function isItem(value: unknown): value is WatchItem {
  if (typeof value !== 'object' || value === null) return false;
  const { kind, id } = value as Partial<WatchItem>;
  return (kind === 'stock' || kind === 'fund') && typeof id === 'string' && id !== '';
}

/** The server keeps this as opaque JSON, so read it defensively: well-formed items only, each once, in saved order. */
function clean(state: Partial<WatchlistState> | null | undefined): WatchItem[] {
  const raw: unknown = state?.items;
  if (!Array.isArray(raw)) return [];
  const items: WatchItem[] = [];
  for (const entry of raw as unknown[]) {
    if (isItem(entry) && !items.some((seen) => same(seen, entry))) items.push({ kind: entry.kind, id: entry.id });
  }
  return items;
}

/**
 * The user's watchlist. Every change is a function of the latest saved list (never of a copy that may be stale), so a
 * change that is replayed after a conflict with another tab still does what the user asked.
 */
export function useWatchlist(): Watchlist {
  const [state, update, status] = usePref('watchlist');
  const items = useMemo(() => clean(state), [state]);

  const has = useCallback((kind: WatchItem['kind'], id: string) => items.some((i) => i.kind === kind && i.id === id), [items]);

  const add = useCallback(
    (kind: WatchItem['kind'], id: string) =>
      update((prev) => {
        const current = clean(prev);
        return current.some((i) => i.kind === kind && i.id === id) ? prev : { items: [...current, { kind, id }] };
      }),
    [update],
  );

  const remove = useCallback(
    (kind: WatchItem['kind'], id: string) =>
      update((prev) => {
        const current = clean(prev);
        return current.some((i) => i.kind === kind && i.id === id)
          ? { items: current.filter((i) => !(i.kind === kind && i.id === id)) }
          : prev;
      }),
    [update],
  );

  const toggle = useCallback(
    (kind: WatchItem['kind'], id: string) =>
      update((prev) => {
        const current = clean(prev);
        return current.some((i) => i.kind === kind && i.id === id)
          ? { items: current.filter((i) => !(i.kind === kind && i.id === id)) }
          : { items: [...current, { kind, id }] };
      }),
    [update],
  );

  const move = useCallback(
    (index: number, delta: number) => {
      const item = items[index];
      if (!item) return;
      update((prev) => {
        const current = clean(prev);
        const from = current.findIndex((i) => same(i, item));
        if (from === -1) return prev;
        const to = Math.min(Math.max(from + Math.trunc(delta), 0), current.length - 1);
        if (to === from) return prev;
        const next = [...current];
        next.splice(from, 1);
        next.splice(to, 0, item);
        return { items: next };
      });
    },
    [items, update],
  );

  return { items, status, has, add, toggle, move, remove };
}
