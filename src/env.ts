import { DEV_AUTH_IN_PRODUCTION_MESSAGE } from './buildGuard';

export type DataMode = 'api' | 'sample';
export type AuthMode = 'session' | 'dev';
export type PrefsMode = 'server' | 'local';

export interface Env {
  apiUrl: string;
  workspaceUrl: string;
  dataMode: DataMode;
  authMode: AuthMode;
  prefs: PrefsMode;
}

type RawEnv = Record<string, string | boolean | undefined>;

const DEFAULT_API_URL = 'http://localhost:8000';
const DEFAULT_WORKSPACE_URL = 'http://localhost:8090';

function pick<T extends string>(
  raw: RawEnv,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const value = raw[key];
  if (typeof value !== 'string' || value === '') return fallback;
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw new Error(`${key} must be ${allowed.join(' or ')}`);
}

function url(raw: RawEnv, key: string, fallback: string): string {
  const value = raw[key];
  return (typeof value !== 'string' || value === '' ? fallback : value).replace(/\/+$/, '');
}

export function parseEnv(raw: RawEnv): Env {
  const dataMode = pick<DataMode>(raw, 'VITE_DATA_MODE', ['api', 'sample'], 'api');
  const authMode = pick<AuthMode>(raw, 'VITE_AUTH_MODE', ['session', 'dev'], 'session');
  // Backstop for the build guard: a production bundle never runs dev auth against live data.
  if (raw.PROD === true && authMode === 'dev' && dataMode !== 'sample') {
    throw new Error(DEV_AUTH_IN_PRODUCTION_MESSAGE);
  }
  return {
    apiUrl: url(raw, 'VITE_API_URL', DEFAULT_API_URL),
    workspaceUrl: url(raw, 'VITE_WORKSPACE_URL', DEFAULT_WORKSPACE_URL),
    dataMode,
    authMode,
    prefs: pick<PrefsMode>(raw, 'VITE_PREFS', ['server', 'local'], dataMode === 'sample' ? 'local' : 'server'),
  };
}

export const env: Env = parseEnv(import.meta.env);
