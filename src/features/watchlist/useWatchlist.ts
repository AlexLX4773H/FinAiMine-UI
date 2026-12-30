import { useCallback, useMemo } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import type { WatchItem, WatchlistState } from '../../lib/prefs/schema';
import { useCountryPref, type PrefStatus } from '../../lib/prefs/usePref';

export interface Watchlist {
  /** The saved items in order, without the Nifty 50 (the panel pins that itself). */
  items: WatchItem[];
  /** The saved list is still being read, so `items` is not yet the user's. */
  status: PrefStatus;
  has(kind: WatchItem['kind'], id: string): boolean;
  /** Adds the item at the end, or does nothing if it is there already. Returns whether the list changed. */
  add(kind: WatchItem['kind'], id: string): boolean;
  /**
   * Moves the item at `index` by `delta` places, stopping at either end. An index outside the list does nothing.
   * Returns whether the list changed.
   */
  move(index: number, delta: number): boolean;
  /** Removes the item, or does nothing if it is not there. Returns whether the list changed. */
  remove(kind: WatchItem['kind'], id: string): boolean;
}

// There is deliberately no toggle: a toggle replayed on a newer saved list (after a conflict, or a read that landed
// late) can undo what the user just asked for. Add and remove say what is wanted, so replaying them is safe.

const same = (a: WatchItem, b: WatchItem) => a.kind === b.kind && a.id === b.id;

function isItem(value: unknown): value is WatchItem {
  if (typeof value !== 'object' || value === null) return false;
  const { kind, id } = value as Partial<WatchItem>;
  return (kind === 'stock' || kind === 'fund') && typeof id === 'string' && id !== '';
}

/** The server keeps this as opaque JSON, so read it defensively: well-formed items only, each once, in saved order. */
function clean(state: Partial<WatchlistState> | null | undefined, allowFunds: boolean): WatchItem[] {
  const raw: unknown = state?.items;
  if (!Array.isArray(raw)) return [];
  const items: WatchItem[] = [];
  for (const entry of raw as unknown[]) {
    if (isItem(entry) && (allowFunds || entry.kind !== 'fund') && !items.some((seen) => same(seen, entry))) {
      items.push({ kind: entry.kind, id: entry.id });
    }
  }
  return items;
}

/**
 * The user's watchlist. Every change is a function of the latest saved list (never of a copy that may be stale), so a
 * change that is replayed after a conflict with another tab still does what the user asked.
 */
export function useWatchlist(): Watchlist {
  const allowFunds = useCountry().hasFunds;
  const [state, update, status] = useCountryPref('watchlist');
  const items = useMemo(() => clean(state, allowFunds), [state, allowFunds]);

  const has = useCallback((kind: WatchItem['kind'], id: string) => items.some((i) => i.kind === kind && i.id === id), [items]);

  // `update` runs its function at once, so `changed` is known when it returns. It stays false when nothing ran
  // (no signed-in user yet) or the function found nothing to do.
  const add = useCallback(
    (kind: WatchItem['kind'], id: string) => {
      if (!allowFunds && kind === 'fund') return false;
      let changed = false;
      update((prev) => {
        const current = clean(prev, allowFunds);
        if (current.some((i) => i.kind === kind && i.id === id)) return prev;
        changed = true;
        return { items: [...current, { kind, id }] };
      });
      return changed;
    },
    [allowFunds, update],
  );

  const remove = useCallback(
    (kind: WatchItem['kind'], id: string) => {
      let changed = false;
      update((prev) => {
        const current = clean(prev, allowFunds);
        if (!current.some((i) => i.kind === kind && i.id === id)) return prev;
        changed = true;
        return { items: current.filter((i) => !(i.kind === kind && i.id === id)) };
      });
      return changed;
    },
    [allowFunds, update],
  );

  const move = useCallback(
    (index: number, delta: number) => {
      const item = items[index];
      if (!item) return false;
      let changed = false;
      update((prev) => {
        const current = clean(prev, allowFunds);
        const from = current.findIndex((i) => same(i, item));
        if (from === -1) return prev;
        const to = Math.min(Math.max(from + Math.trunc(delta), 0), current.length - 1);
        if (to === from) return prev;
        const next = [...current];
        next.splice(from, 1);
        next.splice(to, 0, item);
        changed = true;
        return { items: next };
      });
      return changed;
    },
    [allowFunds, items, update],
  );

  return { items, status, has, add, move, remove };
}
