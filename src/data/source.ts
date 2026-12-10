import { env } from '../env';
import type { Me } from './contract';
import { createHttpSource } from './http';
import { createSampleSource } from './sample/generate';
import type { DataSource } from './types';

export type { DataSource } from './types';

export const DEV_USER: Me = { username: 'dev', role: 'admin' };

/** In dev auth mode there is no sign-in, whichever source serves the data. */
export function withDevAuth(source: DataSource): DataSource {
  return { ...source, me: async () => DEV_USER };
}

function pickSource(): DataSource {
  const base = env.dataMode === 'sample' ? createSampleSource() : createHttpSource(env.apiUrl);
  return env.authMode === 'dev' ? withDevAuth(base) : base;
}

export const dataSource: DataSource = pickSource();
