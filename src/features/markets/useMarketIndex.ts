import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Country } from '../../app/country/country';
import { useCountry } from '../../app/country/CountryContext';
import type { MarketIndexOverview, MarketOverview } from '../../data/contract';
import { useOverview } from '../../data/queries';

export interface ResolvedMarketIndex {
  id: string;
  name: string;
  isMain: boolean;
  /** True only when the server returned two or more registry indexes for this country. */
  hasChoice: boolean;
  /** True when at least one map tile explicitly names this index in `maps`. */
  hasMapStocks: boolean;
  options: readonly MarketIndexOverview[];
  data: MarketIndexOverview;
}

/**
 * Resolves the active index for Markets panels from `overview.indexes` and `?index=`.
 * Unknown values fall back to the country's main index. For the main index, `overview.nifty`
 * supplies the series so older servers and partial responses keep working identically.
 */
export function resolveMarketIndex(
  overview: MarketOverview,
  country: Country,
  requestedId: string | null,
): ResolvedMarketIndex {
  const list = Array.isArray(overview.indexes) ? overview.indexes : [];
  const hasChoice = list.length >= 2;
  const requested = requestedId ? list.find((entry) => entry.id === requestedId) : undefined;
  const mainEntry = list.find((entry) => entry.id === country.indexId);
  const chosen = hasChoice ? requested : undefined;

  if (chosen && chosen.id !== country.indexId) {
    return {
      id: chosen.id,
      name: chosen.name,
      isMain: false,
      hasChoice,
      hasMapStocks: overview.map.some((t) => Array.isArray(t.maps) && t.maps.includes(chosen.id)),
      options: list,
      data: chosen,
    };
  }

  const name = mainEntry?.name ?? country.indexName;
  return {
    id: country.indexId,
    name,
    isMain: true,
    hasChoice,
    hasMapStocks: overview.map.some((t) => Array.isArray(t.maps) && t.maps.includes(country.indexId)),
    options: hasChoice ? list : [],
    data: { id: country.indexId, name, ...overview.nifty },
  };
}

/** Shared `?index=` choice used by both the index panel and the market map. */
export function useMarketIndex() {
  const country = useCountry();
  const overview = useOverview();
  const [params, setParams] = useSearchParams();
  const requestedId = params.get('index');

  const resolved = useMemo(
    () => (overview.data ? resolveMarketIndex(overview.data, country, requestedId) : null),
    [overview.data, country, requestedId],
  );

  const setIndex = useCallback(
    (nextId: string) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (nextId === country.indexId) next.delete('index');
          else next.set('index', nextId);
          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [country.indexId, setParams],
  );

  return { country, requestedId, resolved, setIndex };
}
