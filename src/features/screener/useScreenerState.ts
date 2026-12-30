import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCountry } from '../../app/country/CountryContext';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { parseScreenerQuery, toScreenerQuery, type FilterId, type ScreenerSort, type ScreenerState } from './filters';

/** How long typing must pause before the search is written to the URL. */
export const SEARCH_DEBOUNCE_MS = 200;

export interface ScreenerControls {
  /** What the URL says. This is the screener's state: nothing about the view is held anywhere else. */
  state: ScreenerState;
  /** What is in the search box. Runs ahead of `state.q` by up to the debounce. */
  draft: string;
  setDraft: (text: string) => void;
  toggleFilter: (id: FilterId) => void;
  setSort: (sort: ScreenerSort) => void;
  /** Drops the search and every filter. The sort is a view of the table, not a filter, so it stays. */
  clearFilters: () => void;
}

/**
 * The screener's search, filters and sort, kept in the URL so a view can be shared and Back works.
 * Typing replaces the current entry (a trail of letters in Back would be useless); a chip or a sort adds one.
 */
export function useScreenerState(): ScreenerControls {
  const country = useCountry();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const state = useMemo(() => parseScreenerQuery(search, country), [search, country]);

  const [draft, setDraft] = useState(state.q);
  // The search text the URL holds, or is about to: lets a change from elsewhere (Back, Clear) be told from our own write.
  const written = useRef(state.q);

  // The latest values for the debounced write, which must not re-run just because the URL moved.
  const latest = useRef({ state, pathname, navigate });
  useLayoutEffect(() => {
    latest.current = { state, pathname, navigate };
  });

  useEffect(() => {
    if (state.q === written.current) return;
    written.current = state.q;
    setDraft(state.q);
  }, [state.q]);

  const settled = useDebouncedValue(draft, SEARCH_DEBOUNCE_MS);
  useEffect(() => {
    if (settled === written.current) return;
    written.current = settled;
    const { state: now, pathname: path, navigate: go } = latest.current;
    void go({ pathname: path, search: toScreenerQuery({ ...now, q: settled }) }, { replace: true });
  }, [settled]);

  // A press is judged against what is typed, so letters still waiting for their pause are not lost.
  const change = useCallback(
    (patch: Partial<ScreenerState>) => {
      const next = { ...state, q: draft, ...patch };
      written.current = next.q;
      void navigate({ pathname, search: toScreenerQuery(next) });
    },
    [state, draft, navigate, pathname],
  );

  const toggleFilter = useCallback(
    (id: FilterId) => change({ f: state.f.includes(id) ? state.f.filter((x) => x !== id) : [...state.f, id] }),
    [change, state.f],
  );
  const setSort = useCallback((sort: ScreenerSort) => change({ sort }), [change]);
  const clearFilters = useCallback(() => {
    setDraft('');
    change({ q: '', f: [] });
  }, [change]);

  return { state, draft, setDraft, toggleFilter, setSort, clearFilters };
}
