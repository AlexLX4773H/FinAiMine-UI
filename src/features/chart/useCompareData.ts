import { useQueries, useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import type { Country } from '../../app/country/country';
import { useCountry } from '../../app/country/CountryContext';
import { useMe } from '../../data/queries';
import { canSeeUs } from '../../data/session';
import { dataSource, useDataSource, type DataSource } from '../../data/source';
import { compareTarget, fundCompareId, type ClosePoint } from './compare';

/** One compared series' history as it loads: its closes by date (a fund's NAV counts as its close), oldest first. */
export interface CompareLoad {
  status: 'loading' | 'error' | 'ready';
  points: ClosePoint[];
}

const NO_POINTS: ClosePoint[] = [];

/** The same keys as the stock page and the funds page use, so a series already on screen elsewhere is not fetched again. */
function queryFor(id: string, country: Country, source: DataSource, allowed: boolean) {
  const target = compareTarget(id);
  switch (target.kind) {
    case 'nifty':
      return {
        queryKey: [country.id, 'index', country.indexId, 'history'],
        queryFn: () => source.indexHistory(),
        enabled: allowed,
        select: (history: { bars: { date: string; close: number | null }[] }): ClosePoint[] =>
          history.bars.map(({ date, close }) => ({ date, close })),
      };
    case 'stock':
      return {
        queryKey: [country.id, 'stock', target.symbol.toUpperCase(), 'history'],
        queryFn: () => source.stockHistory(target.symbol),
        enabled: allowed,
        select: (history: { bars: { date: string; close: number | null }[] }): ClosePoint[] =>
          history.bars.map(({ date, close }) => ({ date, close })),
      };
    case 'fund':
      return {
        queryKey: ['fund', target.code, 'nav'],
        queryFn: () => dataSource.fundNav(target.code),
        enabled: country.hasFunds,
        select: (nav: { points: { date: string; nav: number | null }[] }): ClosePoint[] =>
          nav.points.map(({ date, nav: close }) => ({ date, close })),
      };
    default: {
      const unreachable: never = target;
      throw new Error(`Unknown compare target: ${JSON.stringify(unreachable)}`);
    }
  }
}

/** The history of each compared series, by id. A series that is still loading, or failed, has no points yet. */
export function useCompareData(ids: readonly string[]): Record<string, CompareLoad> {
  const country = useCountry();
  const source = useDataSource();
  const me = useMe().data;
  const allowed = country.id !== 'us' || canSeeUs(me);
  const key = ids.join('|');
  const combine = useCallback(
    (results: Array<{ isError: boolean; isSuccess: boolean; data: ClosePoint[] | undefined }>) =>
      Object.fromEntries(
        results.map((result, i): [string, CompareLoad] => [
          key.split('|')[i],
          { status: result.isError ? 'error' : result.isSuccess ? 'ready' : 'loading', points: result.data ?? NO_POINTS },
        ]),
      ),
    [key],
  );
  // The queries are listed once per id, in order, so `combine` can name each result by position.
  const queries = useMemo(
    () => (key === '' ? [] : key.split('|')).map((id) => queryFor(id, country, source, allowed)),
    [key, country, source, allowed],
  );
  return useQueries({ queries, combine });
}

/** The names of the funds (their codes are what the layout stores). Asked only while a fund is on the chart. */
export function useFundNames(enabled: boolean): ReadonlyMap<string, string> {
  const country = useCountry();
  const funds = useQuery({
    queryKey: ['funds'],
    queryFn: () => dataSource.funds(),
    enabled: enabled && country.hasFunds,
  });
  return useMemo(
    () => new Map((funds.data?.funds ?? []).map((row) => [fundCompareId(row.code), row.name || row.code])),
    [funds.data],
  );
}
