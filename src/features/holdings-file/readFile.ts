import { readPdf } from './pdf';
import { readSheets } from './sheets';
import { readGrids } from './table';
import type { ReadOutcome, ReadRequest } from './types';
import { ReadProblem } from './types';

const PDF_MAGIC = '%PDF-';

/** Reads one file, whatever it turns out to be. Runs inside the worker. */
export async function readFile({ bytes, password }: ReadRequest): Promise<ReadOutcome> {
  const data = new Uint8Array(bytes);
  try {
    // The marker may sit after a few stray bytes.
    if (new TextDecoder('latin1').decode(data.subarray(0, 1024)).includes(PDF_MAGIC)) return await readPdf(data, password);
    return { status: 'ok', holdings: readGrids(readSheets(data)) };
  } catch (error) {
    return { status: 'problem', problem: error instanceof ReadProblem ? error.problem : 'broken' };
  }
}
