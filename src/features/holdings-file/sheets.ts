import { read, utils } from 'xlsx';
import type { Cell, Grid } from './types';
import { ReadProblem } from './types';

/** More rows than any holdings report has: the rest of a runaway sheet is not read. */
const MAX_SHEET_ROWS = 5000;

const startsWith = (bytes: Uint8Array, magic: readonly number[]) => magic.every((b, i) => bytes[i] === b);
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0];

function decodeText(bytes: Uint8Array): string {
  if (startsWith(bytes, [0xff, 0xfe])) return new TextDecoder('utf-16le').decode(bytes);
  if (startsWith(bytes, [0xfe, 0xff])) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Reads .xlsx, .xls, .csv, .txt and the HTML tables some brokers save as .xls. The content decides, not the extension. */
export function readSheets(bytes: Uint8Array): Grid[] {
  const binary = startsWith(bytes, ZIP) || startsWith(bytes, OLE);
  const options = { sheetRows: MAX_SHEET_ROWS, cellFormula: false, cellHTML: false, cellStyles: false };
  let book;
  try {
    // raw: text stays text, so a long code or "1,23,456" is not turned into something else on the way in.
    book = binary ? read(bytes, { ...options, type: 'array' }) : read(decodeText(bytes), { ...options, type: 'string', raw: true });
  } catch (error) {
    throw new ReadProblem(error instanceof Error && /password|encrypt/i.test(error.message) ? 'workbook_password' : 'broken');
  }
  const { SheetNames: names, Sheets: sheets } = book;
  return names.map((name) => ({
    name,
    rows: utils.sheet_to_json<Cell[]>(sheets[name] ?? {}, { header: 1, range: 0, raw: true, defval: null, blankrows: true }),
    where: (index) => (names.length > 1 ? `${name}, row ${index + 1}` : `Row ${index + 1}`),
  }));
}
