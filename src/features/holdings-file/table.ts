import { hasIdentity, hasQuantity, isTradeHeading, matchHeader, type Columns } from './headings';
import { paise, readNumber } from './numbers';
import type { Cell, FileHoldings, FileRow, Grid } from './types';
import { ReadProblem } from './types';

export const MAX_ROWS = 500;

const ISIN = /\b[A-Z]{2}[A-Z0-9]{9}\d\b/;
const SYMBOL_LIKE = /^[A-Z0-9][A-Z0-9&.-]{0,23}$/;
const TOTAL_ROW = /^(?:grand |sub |net )?-?\s*total\b/i;
const IDENTITY_LABEL_SOURCE =
  '(?:client\\s*(?:id|code|name)|ucc|dp\\s*id|bo\\s*id|demat(?:\\s*(?:id|no|number|a\\/?c|account))?|folio(?:\\s*(?:no|number))?|account(?:\\s*(?:id|no|number|name))?|a\\/?c(?:\\s*(?:no|number))?|holder(?:\\s+name)?|name\\s+of\\s+(?:the\\s+)?holder|name|pan(?:\\s*(?:no|number))?|aadha?ar(?:\\s*(?:no|number))?|mobile(?:\\s*(?:no|number))?|phone(?:\\s*(?:no|number))?|e-?mail(?:\\s+id)?|address|nominee|broker)';
const EXACT_IDENTITY_LABEL = new RegExp(`^${IDENTITY_LABEL_SOURCE}$`, 'i');
const SEPARATED_IDENTITY_LABEL = new RegExp(`^${IDENTITY_LABEL_SOURCE}\\s*[:\\u2013\\u2014#=.-]`, 'i');
const PAN_LABEL_WITH_VALUE = /^pan\s+[A-Za-z]{5}\d{4}[A-Za-z]\b/i;

function isIdentityCell(text: string): boolean {
  if (!text) return false;
  return EXACT_IDENTITY_LABEL.test(text) || SEPARATED_IDENTITY_LABEL.test(text) || PAN_LABEL_WITH_VALUE.test(text);
}
const COMBINED_SHEET = /\bcombined\b/i;
/** A bare list counts as one when this share of its lines look like a symbol or an ISIN. */
const LIST_SHARE = 0.8;

export type Draft = Omit<FileRow, 'row'>;

export interface Extracted {
  drafts: Draft[];
  /** Rows with an instrument but nothing held (sold out, or sold short). */
  nothingHeld: number;
  pledgedAdded: number;
  availableOnly: boolean;
}

const nothing = (): Extracted => ({ drafts: [], nothingHeld: 0, pledgedAdded: 0, availableOnly: false });

const words = (cell: Cell | undefined): string => (cell == null ? '' : String(cell).replace(/\s+/g, ' ').trim());

export function findIsin(text: string): string {
  return ISIN.exec(text.toUpperCase())?.[0] ?? '';
}

function costOf(row: readonly Cell[], c: Columns, held: number, quantity: number): number | null {
  const average = c.average === undefined ? null : readNumber(row[c.average]);
  const total = c.total === undefined ? null : readNumber(row[c.total]);
  // A total covers the quantity in its own row; once pledged shares are added only the average price still fits.
  if (total !== null && total > 0 && held === quantity) return paise(total);
  if (average !== null && average > 0) return paise(average * held);
  // Zero is what brokers print for a cost they don't know (shares moved in from elsewhere), so it is not a cost.
  return null;
}

/** Adds one row under a heading to `out`. Anything without an instrument (a total, a blank, a caption) is passed over. */
export function readRow(row: readonly Cell[], c: Columns, where: string, out: Extracted): void {
  const at = (index: number | undefined) => (index === undefined ? '' : words(row[index]));
  let symbol = at(c.symbol).toUpperCase();
  let name = at(c.name);
  const rawSymbol = at(c.symbol);
  const rawName = at(c.name);
  const rawIsin = c.isin === undefined ? '' : at(c.isin);
  // Skip rows where any identifying cell is an identity label (exact, or label + separator + value, or PAN + PAN value),
  // even when the row has a quantity. Real companies starting like a label (e.g. "Pan India Corporation Ltd") are kept.
  if (isIdentityCell(rawName) || isIdentityCell(rawSymbol) || isIdentityCell(rawIsin)) return;

  const isin = findIsin(c.isin === undefined ? row.map(words).join(' ') : rawIsin);
  const code = at(c.schemeCode);
  const schemeCode = /^\d{5,6}$/.test(code) ? code : '';

  const total = c.quantity === undefined ? null : readNumber(row[c.quantity]);
  let held = total;
  if (c.quantity === undefined && c.available !== undefined) {
    const free = readNumber(row[c.available]);
    const pledged = c.pledged.reduce((sum, index) => sum + Math.max(0, readNumber(row[index]) ?? 0), 0);
    held = free === null ? null : free + pledged;
    if (pledged > 0) out.pledgedAdded += 1;
    else if (c.pledged.length === 0) out.availableOnly = true;
  }

  // Some files put a fund's name under "Symbol", and others a symbol under "Stock".
  if (symbol.includes(' ')) {
    name = name || at(c.symbol);
    symbol = '';
  } else if (!symbol && name === name.toUpperCase() && SYMBOL_LIKE.test(name)) {
    symbol = name;
  }
  if (!isin && !symbol && !schemeCode && !name) return;
  if (!isin && (TOTAL_ROW.test(name) || TOTAL_ROW.test(symbol))) return;

  if (hasQuantity(c)) {
    // A line with no figure under the quantity heading is a caption or a wrapped name, unless an ISIN says otherwise.
    if (held === null && !isin) return;
    if (held !== null && held <= 0) {
      out.nothingHeld += 1;
      return;
    }
  }
  const base = c.quantity === undefined && c.available !== undefined ? readNumber(row[c.available]) : total;
  out.drafts.push({
    where,
    isin,
    symbol: symbol.slice(0, 60),
    exchange: at(c.exchange).slice(0, 20),
    schemeCode,
    name: name.slice(0, 200),
    quantity: held,
    cost: held === null ? null : costOf(row, c, held, base ?? held),
  });
}

/** Every table of holdings on one sheet: a heading row starts one, and the next heading row ends it. */
function readGrid(grid: Grid): Extracted & { trades: boolean } {
  const out = { ...nothing(), trades: false };
  let columns: Columns | null = null;
  grid.rows.forEach((row, index) => {
    if (row.some((cell) => typeof cell === 'string' && isTradeHeading(cell)) && matchHeader(row).found > 0) {
      out.trades = true;
      columns = null;
      return;
    }
    const header = matchHeader(row);
    if (hasIdentity(header.columns) && (hasQuantity(header.columns) || header.found >= 2)) {
      columns = header.columns;
      return;
    }
    if (columns) readRow(row, columns, grid.where(index), out);
  });
  return out;
}

/** A plain list of symbols or ISINs, one a line, with or without a heading over it. */
function readList(grid: Grid): Extracted {
  const out = nothing();
  const lines = grid.rows
    .map((row, index) => ({ text: words(row.find((cell) => words(cell) !== '')), index }))
    .filter((line) => line.text !== '');
  if (lines.length > 0 && matchHeader([lines[0].text]).found === 1) lines.shift();
  const usable = lines.filter(({ text }) => findIsin(text) !== '' || SYMBOL_LIKE.test(text));
  if (usable.length === 0 || usable.length < lines.length * LIST_SHARE) return out;
  for (const { text, index } of usable) {
    const isin = findIsin(text);
    out.drafts.push({
      where: grid.where(index), isin, symbol: isin ? '' : text, exchange: '', schemeCode: '', name: '', quantity: null, cost: null,
    });
  }
  return out;
}

const identity = (d: Draft) => `${d.isin || d.symbol || d.schemeCode || d.name}|${d.quantity ?? ''}`;

/** Zerodha's workbook repeats every holding on a "Combined" sheet, and others repeat theirs too: each is counted once. */
function withoutRepeats(sheets: { name: string; found: Extracted }[]): Extracted[] {
  const others = sheets.filter((s) => !COMBINED_SHEET.test(s.name));
  const kept: Extracted[] = [];
  const seen = new Set<string>();
  for (const { found } of others.length > 0 ? others : sheets) {
    const ids = found.drafts.map(identity);
    if (ids.length > 0 && ids.every((id) => seen.has(id))) continue;
    ids.forEach((id) => seen.add(id));
    kept.push(found);
  }
  return kept;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Numbers the rows and says what was left out or added. */
export function finish(parts: readonly Extracted[], notes: string[] = []): FileHoldings {
  const drafts = parts.flatMap((p) => p.drafts);
  if (drafts.length > MAX_ROWS) throw new ReadProblem('too_many_rows');
  const nothingHeld = parts.reduce((sum, p) => sum + p.nothingHeld, 0);
  const pledged = parts.reduce((sum, p) => sum + p.pledgedAdded, 0);
  const all = [...notes];
  if (pledged > 0) all.push(`Pledged shares were added to ${plural(pledged, 'holding', 'holdings')}.`);
  if (parts.some((p) => p.availableOnly && p.drafts.length > 0)) {
    all.push('The file gives the quantity free to sell. Shares you pledged or that are still settling may be missing.');
  }
  if (nothingHeld > 0) all.push(`${plural(nothingHeld, 'row', 'rows')} with nothing held ${nothingHeld === 1 ? 'was' : 'were'} left out.`);
  return { rows: drafts.map((d, i) => ({ row: i + 1, ...d })), notes: all };
}

export function readGrids(grids: readonly Grid[]): FileHoldings {
  const tables = grids.map((grid) => ({ name: grid.name, found: readGrid(grid) }));
  const holding = tables.filter((t) => t.found.drafts.length > 0 || t.found.nothingHeld > 0);
  if (holding.length > 0) return finish(withoutRepeats(holding));
  if (tables.some((t) => t.found.trades)) throw new ReadProblem('transactions');
  const lists = grids.map(readList).filter((found) => found.drafts.length > 0);
  if (lists.length > 0) return finish(lists);
  throw new ReadProblem('no_table');
}
