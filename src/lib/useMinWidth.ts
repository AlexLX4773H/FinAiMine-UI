import { useCallback, useSyncExternalStore } from 'react';

/** True while the window is at least `px` wide, following resizes. */
export function useMinWidth(px: number): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      // Without matchMedia (a bare test DOM) the window's own resize stands in for it.
      if (typeof window.matchMedia !== 'function') {
        window.addEventListener('resize', listener);
        return () => window.removeEventListener('resize', listener);
      }
      const list = window.matchMedia(`(min-width: ${px}px)`);
      list.addEventListener('change', listener);
      return () => list.removeEventListener('change', listener);
    },
    [px],
  );
  const current = useCallback(
    () => (typeof window.matchMedia !== 'function' ? window.innerWidth >= px : window.matchMedia(`(min-width: ${px}px)`).matches),
    [px],
  );
  return useSyncExternalStore(subscribe, current);
}
