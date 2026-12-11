import { useSyncExternalStore } from 'react';
import type { Band, PrefsState } from '../../lib/prefs/schema';

export type SidebarPref = PrefsState['sidebar'][Band];
export type DockPref = PrefsState['dock'][Band];
export type SidebarState = 'expanded' | 'rail' | 'hidden';
/** "overlay" is a drawer over the content; "page" means the dock is not a column at all (mobile has a Watchlist page). */
export type DockState = 'open' | 'closed' | 'overlay' | 'page';

/** Smallest window width of each band (design §7.4). */
const WIDE_MIN = 1440;
const DESKTOP_MIN = 1200;
const COMPACT_MIN = 960;

export function bandFor(width: number): Band {
  if (width >= WIDE_MIN) return 'wide';
  if (width >= DESKTOP_MIN) return 'desktop';
  if (width >= COMPACT_MIN) return 'compact';
  return 'mobile';
}

export function effectiveSidebar(band: Band, pref: SidebarPref): SidebarState {
  if (band === 'mobile') return 'hidden';
  if (pref !== 'auto') return pref;
  return band === 'wide' ? 'expanded' : 'rail';
}

/**
 * On compact windows the dock is a modal drawer, so its open state is never saved: it is `overlayOpen` (session state
 * held by the shell), and a saved "open" reads as closed. Otherwise a reload would open a modal over the page.
 */
export function effectiveDock(band: Band, pref: DockPref, overlayOpen = false): DockState {
  if (band === 'mobile') return 'page';
  if (band === 'compact') return overlayOpen ? 'overlay' : 'closed';
  if (pref !== 'auto') return pref;
  return 'open';
}

const QUERIES = [WIDE_MIN, DESKTOP_MIN, COMPACT_MIN].map((min) => `(min-width: ${min}px)`);

function currentBand(): Band {
  // Without matchMedia (a bare test DOM) the window width stands in for it.
  if (typeof window.matchMedia !== 'function') return bandFor(window.innerWidth);
  const [wide, desktop, compact] = QUERIES.map((query) => window.matchMedia(query).matches);
  if (wide) return 'wide';
  if (desktop) return 'desktop';
  return compact ? 'compact' : 'mobile';
}

function subscribe(listener: () => void): () => void {
  if (typeof window.matchMedia !== 'function') {
    window.addEventListener('resize', listener);
    return () => window.removeEventListener('resize', listener);
  }
  const lists = QUERIES.map((query) => window.matchMedia(query));
  lists.forEach((list) => list.addEventListener('change', listener));
  return () => lists.forEach((list) => list.removeEventListener('change', listener));
}

/** The width band of the window, following resizes. */
export function useBand(): Band {
  return useSyncExternalStore(subscribe, currentBand);
}
