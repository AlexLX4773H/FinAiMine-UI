import { useEffect } from 'react';
import type { WatchItem } from '../../lib/prefs/schema';
import { useCountryPref } from '../../lib/prefs/usePref';

/** How many opened items the palette remembers. */
export const RECENT_MAX = 5;

function isItem(value: unknown): value is WatchItem {
  if (typeof value !== 'object' || value === null) return false;
  const { kind, id } = value as Partial<WatchItem>;
  return (kind === 'stock' || kind === 'fund') && typeof id === 'string' && id !== '';
}

/** The server keeps prefs as opaque JSON, so read the list defensively: well-formed items only, each once. */
export function cleanRecent(raw: unknown): WatchItem[] {
  if (!Array.isArray(raw)) return [];
  const items: WatchItem[] = [];
  for (const entry of raw as unknown[]) {
    if (isItem(entry) && !items.some((seen) => seen.kind === entry.kind && seen.id === entry.id)) {
      items.push({ kind: entry.kind, id: entry.id });
    }
  }
  return items;
}

/**
 * Notes that the page for this stock or fund was opened: it goes to the front of the saved Recent list, which keeps
 * the last 5 with no repeats. The change is a function of the latest saved list, so it still does what it says when
 * it is replayed after the first read lands or after a conflict.
 */
export function useRecordRecent(kind: WatchItem['kind'], id: string): void {
  const [, update] = useCountryPref('prefs');
  useEffect(() => {
    if (id === '') return;
    update((prev) => ({
      ...prev,
      recent: [{ kind, id }, ...cleanRecent(prev.recent).filter((i) => !(i.kind === kind && i.id === id))].slice(0, RECENT_MAX),
    }));
  }, [kind, id, update]);
}
