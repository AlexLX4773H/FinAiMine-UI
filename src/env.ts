import { DEV_AUTH_IN_PRODUCTION_MESSAGE } from './buildGuard';

export type DataMode = 'api' | 'sample';
export type AuthMode = 'session' | 'dev';
export type PrefsMode = 'server' | 'local';

export interface Env {
  /** Base URL for non-chat Data APIs (empty string means same-origin proxy). */
  dataUrl: string;
  /** Base URL for AI chat APIs (empty string means same-origin proxy). */
  aiUrl: string;
  /** Legacy alias kept for compatibility; points to the AI service URL. */
  apiUrl: string;
  /** Base URL for Data workspace auth/account pages (empty string means same-origin proxy). */
  workspaceUrl: string;
  /** Endpoint probed for Data health (independent of AI and /api/me). */
  dataHealthUrl: string;
  /** Endpoint probed for AI health (independent of Data and /api/me). */
  aiHealthUrl: string;
  dataMode: DataMode;
  authMode: AuthMode;
  prefs: PrefsMode;
}

type RawEnv = Record<string, string | boolean | undefined>;

const DEFAULT_DATA_URL = 'http://localhost:8090';
const DEFAULT_AI_URL = 'http://localhost:8000';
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

function readUrl(raw: RawEnv, keys: readonly string[], fallback: string): string {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === 'string' && value.trim() !== '') {
      const trimmed = value.trim();
      if (trimmed === 'same-origin' || trimmed === '/') return '';
      return trimmed.replace(/\/+$/, '');
    }
  }
  return fallback.replace(/\/+$/, '');
}

export function parseEnv(raw: RawEnv): Env {
  const dataMode = pick<DataMode>(raw, 'VITE_DATA_MODE', ['api', 'sample'], 'api');
  const authMode = pick<AuthMode>(raw, 'VITE_AUTH_MODE', ['session', 'dev'], 'session');
  // Backstop for the build guard: a production bundle never runs dev auth against live data.
  if (raw.PROD === true && authMode === 'dev' && dataMode !== 'sample') {
    throw new Error(DEV_AUTH_IN_PRODUCTION_MESSAGE);
  }
  const dataUrl = readUrl(raw, ['VITE_DATA_URL', 'VITE_WORKSPACE_URL'], DEFAULT_DATA_URL);
  const aiUrl = readUrl(raw, ['VITE_AI_URL', 'VITE_API_URL'], DEFAULT_AI_URL);
  const workspaceUrl = readUrl(raw, ['VITE_WORKSPACE_URL', 'VITE_DATA_URL'], DEFAULT_WORKSPACE_URL);
  const dataHealthUrl = dataUrl === '' ? '/health/data' : `${dataUrl}/api/health`;
  const aiHealthUrl = aiUrl === '' ? '/health/ai' : `${aiUrl}/api/health`;

  return {
    dataUrl,
    aiUrl,
    apiUrl: aiUrl,
    workspaceUrl,
    dataHealthUrl,
    aiHealthUrl,
    dataMode,
    authMode,
    prefs: pick<PrefsMode>(raw, 'VITE_PREFS', ['server', 'local'], dataMode === 'sample' ? 'local' : 'server'),
  };
}

export const env: Env = parseEnv(import.meta.env);
