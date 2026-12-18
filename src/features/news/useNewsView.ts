import { useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { parseNewsQuery, toNewsSearch, type NewsView } from './query';

export interface NewsViewControls {
  /** What the address says. The page's filters are nothing but this. */
  view: NewsView;
  /** Applies a change as a new history entry, so Back undoes it. Nothing on the page is typed straight into the address. */
  change: (patch: Partial<NewsView>) => void;
}

/** The news page's filters, kept in the address so a view can be shared, linked to (Markets, the stock page) and stepped back through. */
export function useNewsView(): NewsViewControls {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const view = useMemo(() => parseNewsQuery(search), [search]);
  const change = useCallback(
    (patch: Partial<NewsView>) => {
      const next = { ...view, ...patch };
      // The watchlist and hand-picked stocks are two ways of saying which stocks; the one just chosen wins.
      if (patch.mine === true) next.symbols = [];
      else if (patch.symbols && patch.symbols.length > 0) next.mine = false;
      void navigate({ pathname, search: toNewsSearch(next) });
    },
    [view, navigate, pathname],
  );
  return { view, change };
}
