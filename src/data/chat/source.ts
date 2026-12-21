import { env } from '../../env';
import { createHttpChatSource } from './http';
import { createSampleChatSource } from './sample';
import type { ChatSource } from './types';

export type { ChatSource } from './types';

/**
 * Vite swaps `import.meta.env.VITE_DATA_MODE` for its literal value at build time. In an api bundle
 * this folds to `false`, so the sample chat source and everything only it imports are tree-shaken out
 * (static top-level imports only; there is no lazy `import()`).
 */
const SAMPLE_BUILD = import.meta.env.VITE_DATA_MODE === 'sample';

const apiUrl = typeof env.apiUrl === 'string' && env.apiUrl !== '' ? env.apiUrl : 'http://localhost:8000';

export const chatSource: ChatSource = SAMPLE_BUILD
  ? createSampleChatSource()
  : createHttpChatSource(apiUrl);
