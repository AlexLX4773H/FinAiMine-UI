import type { ReadOutcome } from './types';

export const MAX_FILE_MB = 10;
export const ACCEPTED = '.csv,.xlsx,.xls,.xlsm,.pdf,.txt,.tsv,.html,.htm';
const EXTENSION = /\.(csv|xlsx|xls|xlsm|pdf|txt|tsv|html?)$/i;
const TIMEOUT_MS = 45_000;
const KIND = 'holdings-file';

/**
 * Reads a broker's file in a worker inside this browser. The file and its password go nowhere else.
 * `signal` stops the reading, and then the promise never settles.
 */
export async function readHoldingsFile(file: File, password?: string, signal?: AbortSignal): Promise<ReadOutcome> {
  if (!EXTENSION.test(file.name)) return { status: 'problem', problem: 'type' };
  if (file.size > MAX_FILE_MB * 1024 * 1024) return { status: 'problem', problem: 'too_large' };
  if (file.size === 0) return { status: 'problem', problem: 'broken' };
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return { status: 'problem', problem: 'broken' };
  }
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module' });
    const stop = () => {
      window.clearTimeout(timer);
      worker.terminate();
    };
    const done = (outcome: ReadOutcome) => {
      stop();
      if (!signal?.aborted) resolve(outcome);
    };
    const timer = window.setTimeout(() => done({ status: 'problem', problem: 'timeout' }), TIMEOUT_MS);
    signal?.addEventListener('abort', stop, { once: true });
    worker.addEventListener('message', (event: MessageEvent<{ kind?: string; outcome: ReadOutcome }>) => {
      if (event.data.kind === KIND) done(event.data.outcome);
    });
    worker.addEventListener('error', () => done({ status: 'problem', problem: 'broken' }));
    worker.postMessage({ kind: KIND, name: file.name, bytes, password }, [bytes]);
  });
}
