import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import type { CountryId } from '../country/country';
import { useCountry } from '../country/CountryContext';
import { getDataLoadingTracker } from '../../data/dataLoading';
import styles from './DataLoadingNotice.module.css';

const DATA_LOADING_COPY: Record<CountryId, string> = {
  in: 'India data is loading. This page fills in by itself.',
  us: 'US data is loading. This page fills in by itself.',
};

/**
 * Calm single-line notice shown while FinAiMine-Data answers startup queries with HTTP 503 `code: "data_loading"`.
 * Mounted once in the shell so screen readers announce it once while each page keeps its own placeholders.
 */
export function DataLoadingNotice() {
  const country = useCountry();
  const client = useQueryClient();
  const tracker = getDataLoadingTracker(client);
  const getSnapshot = useCallback(() => tracker.isLoading(country.id), [tracker, country.id]);
  const loading = useSyncExternalStore(tracker.subscribe, getSnapshot);
  if (!loading) return null;
  return (
    <div className={styles.notice} role="status" aria-live="polite" data-testid="data-loading-notice">
      <p className={styles.text}>{DATA_LOADING_COPY[country.id]}</p>
    </div>
  );
}
