import { getDocument, PasswordException, PasswordResponses } from 'pdfjs-dist/legacy/build/pdf.mjs';
// Sets globalThis.pdfjsWorker, so the reader runs in this same worker instead of starting one of its own.
import 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
import { readPdfLines, toLines, type Line, type Piece } from './pdfLayout';
import type { ReadOutcome } from './types';
import { ReadProblem } from './types';

const MAX_PAGES = 60;
const MIN_TEXT = 20;

/** Reads the text of a PDF and finds its holdings. Text only: nothing in the file is drawn, run or fetched. */
export async function readPdf(bytes: Uint8Array, password?: string): Promise<ReadOutcome> {
  const task = getDocument({
    data: bytes,
    password,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    useWasm: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > MAX_PAGES) throw new ReadProblem('too_long');
    const lines: Line[] = [];
    let characters = 0;
    for (let number = 1; number <= doc.numPages; number += 1) {
      const page = await doc.getPage(number);
      const { height } = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const pieces: Piece[] = [];
      for (const item of content.items) {
        if (!('str' in item) || item.str.trim() === '') continue;
        characters += item.str.length;
        const transform = item.transform as number[];
        pieces.push({ text: item.str, x: transform[4], y: height - transform[5], width: item.width, height: item.height || 8 });
      }
      lines.push(...toLines(pieces, number));
      page.cleanup();
    }
    if (characters < MIN_TEXT) throw new ReadProblem('no_text');
    return { status: 'ok', holdings: readPdfLines(lines) };
  } catch (error) {
    if (error instanceof PasswordException) return { status: 'password', wrong: error.code === PasswordResponses.INCORRECT_PASSWORD };
    if (error instanceof ReadProblem) throw error;
    throw new ReadProblem('broken');
  } finally {
    await task.destroy();
  }
}
