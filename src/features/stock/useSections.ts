import { usePref } from '../../lib/prefs/usePref';

/**
 * Which sections of a dock's Details are open, from the saved prefs: the ones named in `sectionsClosed` are folded. One
 * list holds every page's sections, so each page names its own ids. A pref saved before sections existed has none of it:
 * every section is open.
 */
export function useSections<Id extends string>() {
  const [prefs, update] = usePref('prefs');
  const stored: unknown = prefs.sectionsClosed;
  const closed = Array.isArray(stored) ? (stored as string[]) : [];
  return {
    isOpen: (id: Id) => !closed.includes(id),
    toggle: (id: Id) =>
      update((prev) => {
        const now = Array.isArray(prev.sectionsClosed) ? prev.sectionsClosed : [];
        return { ...prev, sectionsClosed: now.includes(id) ? now.filter((s) => s !== id) : [...now, id] };
      }),
  };
}
