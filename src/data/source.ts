import { env } from '../env';
import type { Me } from './contract';
import { createHttpSource } from './http';
import { createSampleSource } from './sample/generate';
import type { DataSource } from './types';

export type { DataSource } from './types';

export const DEV_USER: Me = { username: 'dev', role: 'admin', predictions: true };

/** In dev auth mode there is no sign-in, whichever source serves the data. */
export function withDevAuth(source: DataSource): DataSource {
  return { ...source, me: async () => DEV_USER };
}

/**
 * Vite swaps `import.meta.env.VITE_DATA_MODE` for its literal value at build time. In an api bundle
 * this folds to `false`, so the sample generator and everything only it imports are tree-shaken out
 * (static top-level imports only; there is no lazy `import()`). `env.dataMode` is parsed from the
 * same variable, so the two always agree.
 */
const SAMPLE_BUILD = import.meta.env.VITE_DATA_MODE === 'sample';

function pickSource(): DataSource {
  const base = SAMPLE_BUILD ? createSampleSource() : createHttpSource(env.dataUrl);
  return env.authMode === 'dev' ? withDevAuth(base) : base;
}

export const dataSource: DataSource = pickSource();
