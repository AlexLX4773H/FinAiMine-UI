import { useCountry } from '../app/country/CountryContext';
import type { CountryId } from '../app/country/country';
import { env } from '../env';
import type { Me } from './contract';
import { ActionError } from './errors';
import { createHttpSource } from './http';
import { createSampleSource } from './sample/generate';
import type { DataSource } from './types';

export type { DataSource } from './types';

export const DEV_USER: Me = { username: 'dev', account_id: 'dev-account', role: 'admin', predictions: true, workspace_url: null };

const SAMPLE_ROLE_KEY = 'finaimine:sample-role';

function sampleMe(): Me {
  try {
    const role = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SAMPLE_ROLE_KEY) : null;
    if (role === 'reader') {
      return { ...DEV_USER, role: 'reader', predictions: true, us_access: false, workspace_url: null };
    }
    if (role === 'viewer') {
      return { ...DEV_USER, role: 'viewer', predictions: false, us_access: false, workspace_url: null };
    }
  } catch {
    // Ignore storage errors (private mode).
  }
  return { ...DEV_USER, us_access: true };
}

const DEV_ACCOUNT_DISABLED = 'Account changes are disabled in dev mode.';

/** In dev auth mode there is no sign-in or real account backend, whichever source serves the data. */
export function withDevAuth(source: DataSource): DataSource {
  return {
    ...source,
    me: async () => (SAMPLE_BUILD ? sampleMe() : DEV_USER),
    profile: async (expectedUser) => ({
      username: expectedUser || DEV_USER.username,
      role: DEV_USER.role,
      email: null,
      access_request: null,
    }),
    updateEmail: async () => {
      throw new ActionError(DEV_ACCOUNT_DISABLED, 403);
    },
    changePassword: async () => {
      throw new ActionError(DEV_ACCOUNT_DISABLED, 403);
    },
    createAccessRequest: async () => {
      throw new ActionError(DEV_ACCOUNT_DISABLED, 403);
    },
    withdrawAccessRequest: async () => {
      throw new ActionError(DEV_ACCOUNT_DISABLED, 403);
    },
  };
}

/**
 * Vite swaps `import.meta.env.VITE_DATA_MODE` for its literal value at build time. In an api bundle
 * this folds to `false`, so the sample generator and everything only it imports are tree-shaken out
 * (static top-level imports only; there is no lazy `import()`). `env.dataMode` is parsed from the
 * same variable, so the two always agree.
 */
const SAMPLE_BUILD = import.meta.env.VITE_DATA_MODE === 'sample';

function pickSource(country: CountryId): DataSource {
  const base = SAMPLE_BUILD ? createSampleSource(undefined, country) : createHttpSource(env.dataUrl, fetch, country);
  return env.authMode === 'dev' ? withDevAuth(base) : base;
}

const sources: Record<CountryId, DataSource> = {
  in: pickSource('in'),
  us: pickSource('us'),
};

/** Returns the DataSource bound to a specific country (`in` or `us`). */
export function dataSourceFor(country: CountryId): DataSource {
  return sources[country];
}

/** Returns the DataSource for the active country from the current route. */
export function useDataSource(): DataSource {
  const { id } = useCountry();
  return dataSourceFor(id);
}

export const dataSource: DataSource = sources.in;
