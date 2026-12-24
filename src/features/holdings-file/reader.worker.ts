// A worker of its own for each file: a file that hangs or runs out of memory takes only this down, not the page.
import { readFile } from './readFile';
import type { ReadRequest } from './types';

/** Marks this worker's answer: the PDF library also posts messages of its own from here. */
const ANSWER = 'holdings-file';

self.addEventListener('message', (event: MessageEvent<ReadRequest & { kind?: string }>) => {
  if (event.data.kind !== ANSWER) return;
  void readFile(event.data).then((outcome) => self.postMessage({ kind: ANSWER, outcome }));
});
