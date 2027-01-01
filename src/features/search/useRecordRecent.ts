import { useEffect } from 'react';
import { cleanWatchItems } from '../../lib/prefs/normalise';
import type { WatchItem } from '../../lib/prefs/schema';
import { useCountryPref } from '../../lib/prefs/usePref';

/** How many opened items the palette remembers. */
export const RECENT_MAX = 5;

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
      recent: [{ kind, id }, ...cleanWatchItems(prev.recent).filter((i) => !(i.kind === kind && i.id === id))].slice(0, RECENT_MAX),
    }));
  }, [kind, id, update]);
}
