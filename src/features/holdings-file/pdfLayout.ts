import { hasIdentity, hasQuantity, isTradeHeading, matchHeader, type Columns } from './headings';
import { paise, readNumber } from './numbers';
import { findIsin, finish, readRow, type Extracted } from './table';
import type { Cell, FileHoldings } from './types';
import { ReadProblem } from './types';

/** A run of text on a page. `y` grows downwards. */
export interface Piece {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Segment {
  text: string;
  x0: number;
  x1: number;
}

export interface Line {
  page: number;
  y: number;
  height: number;
  cells: Segment[];
}

const SAME_LINE = 0.45;
/** A gap wider than this many text heights starts a new column. Words within one sit about a quarter apart. */
const COLUMN_GAP = 0.8;
const WORD_GAP = 0.12;
const HEADER_LINES = 4;
const HEADER_SPACING = 2.4;

/** Pieces of one page put back into lines, and each line into the columns its gaps show. */
export function toLines(pieces: readonly Piece[], page: number): Line[] {
  const rows: { y: number; height: number; pieces: Piece[] }[] = [];
  for (const piece of pieces.filter((p) => p.text.trim() !== '').sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row: (typeof rows)[number] | undefined = rows[rows.length - 1];
    if (row && Math.abs(piece.y - row.y) <= Math.max(row.height, piece.height) * SAME_LINE) row.pieces.push(piece);
    else rows.push({ y: piece.y, height: piece.height, pieces: [piece] });
  }
  return rows.map((row) => {
    const cells: Segment[] = [];
    for (const p of row.pieces.sort((a, b) => a.x - b.x)) {
      const last: Segment | undefined = cells[cells.length - 1];
      const gap = last ? p.x - last.x1 : Infinity;
      if (last && gap <= row.height * COLUMN_GAP) {
        last.text += (gap > row.height * WORD_GAP && !last.text.endsWith(' ') ? ' ' : '') + p.text;
        last.x1 = Math.max(last.x1, p.x + p.width);
      } else {
        cells.push({ text: p.text, x0: p.x, x1: p.x + p.width });
      }
    }
    return { page, y: row.y, height: row.height, cells: cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })) };
  });
}

const lineText = (line: Line) => line.cells.map((c) => c.text).join('  ');
const overlap = (a: Segment, b: Segment) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);

/** Headings often wrap, so lines under each other are joined column by column. */
function stack(lines: readonly Line[]): Segment[] {
  const columns: Segment[] = [];
  for (const line of lines) {
    for (const cell of line.cells) {
      const under = columns.filter((c) => overlap(c, cell) > 0);
      if (under.length === 1) {
        under[0].text += ` ${cell.text}`;
        under[0].x0 = Math.min(under[0].x0, cell.x0);
        under[0].x1 = Math.max(under[0].x1, cell.x1);
      } else {
        columns.push({ ...cell });
      }
    }
  }
  return columns.sort((a, b) => a.x0 - b.x0);
}

interface Heading {
  segments: Segment[];
  columns: Columns;
  lines: number;
}

/** The best reading of a table heading that starts on this line, trying it alone and with the lines below it. */
function headingAt(lines: readonly Line[], start: number): Heading | null {
  let best: (Heading & { score: number }) | null = null;
  for (let count = 1; count <= HEADER_LINES && start + count <= lines.length; count += 1) {
    const last = lines[start + count - 1];
    const before = count > 1 ? lines[start + count - 2] : null;
    if (before && (last.page !== before.page || last.y - before.y > before.height * HEADER_SPACING)) break;
    // A line with a figure or an ISIN in it is data, so the heading ended above it.
    if (last.cells.some((c) => readNumber(c.text) !== null || findIsin(c.text) !== '')) break;
    const segments = stack(lines.slice(start, start + count));
    const match = matchHeader(segments.map((s) => s.text));
    if (!hasIdentity(match.columns) || !hasQuantity(match.columns)) continue;
    const score = match.found * 2 + match.columns.pledged.length - match.repeated;
    if (!best || score >= best.score) best = { segments, columns: match.columns, lines: count, score };
  }
  return best;
}

/** The column a cell belongs to: the heading it overlaps most, else the nearest one. */
function columnOf(cell: Segment, segments: readonly Segment[]): number {
  let best = 0;
  let bestOverlap = -Infinity;
  segments.forEach((s, index) => {
    const shared = overlap(cell, s);
    if (shared > bestOverlap) {
      best = index;
      bestOverlap = shared;
    }
  });
  return best;
}

function readTables(lines: readonly Line[]): Extracted {
  const out: Extracted = { drafts: [], nothingHeld: 0, pledgedAdded: 0, availableOnly: false };
  let heading: Heading | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const next = headingAt(lines, i);
    if (next) {
      heading = next;
      i += next.lines - 1;
      continue;
    }
    if (!heading) continue;
    const { segments, columns } = heading;
    const row: Cell[] = segments.map(() => null);
    for (const cell of lines[i].cells) {
      const index = columnOf(cell, segments);
      row[index] = row[index] === null ? cell.text : `${row[index]} ${cell.text}`;
    }
    const held = columns.quantity ?? columns.available;
    // Wrapped names and small print have nothing under the quantity heading.
    if (held === undefined || readNumber(row[held]) === null) continue;
    readRow(row, columns, `Page ${lines[i].page}`, out);
  }
  return out;
}

const CLOSING = /closing\s+unit\s+balance\s*:?\s*(\(?-?[\d,]*\.?\d+\)?)/i;
const TOTAL_COST = /total\s+cost\s+value\s*:?\s*(?:inr|rs\.?|₹)?\s*([\d,]*\.?\d+)/i;
/** An ISIN after its label; the line may break in the middle of it. */
const LABELLED_ISIN = /ISIN\s*:?\s*((?:[A-Z0-9]\s*){11}\d)/gi;
const SCHEME_NAME = /(?:^|\s)(?:[A-Z0-9]{2,10}\s?-\s?)?([A-Za-z][^:]{8,160}?)\s*-?\s*\(?\s*ISIN\s*:/;

/**
 * A fund statement (CAMS, KFintech): each scheme ends with its labelled closing balance. The scheme is the one ISIN named
 * since the previous closing balance. Two different ones there, or none, and the block is left out rather than guessed at.
 */
function readFundStatement(lines: readonly Line[]): { found: Extracted; unclear: number } {
  const found: Extracted = { drafts: [], nothingHeld: 0, pledgedAdded: 0, availableOnly: false };
  let unclear = 0;
  let block: string[] = [];
  lines.forEach((line) => {
    const text = lineText(line);
    const closing = CLOSING.exec(text);
    if (!closing) {
      block.push(text);
      return;
    }
    const all = block.join('\n');
    block = [];
    const units = readNumber(closing[1]);
    if (units !== null && units <= 0) {
      found.nothingHeld += 1;
      return;
    }
    const isins = new Set([...all.matchAll(LABELLED_ISIN)].map((m) => findIsin(m[1].replace(/\s+/g, ''))).filter(Boolean));
    if (units === null || isins.size !== 1) {
      unclear += 1;
      return;
    }
    const cost = readNumber(TOTAL_COST.exec(text)?.[1]);
    const schemeLine = all.split('\n').filter((l) => /ISIN/i.test(l)).pop() ?? '';
    found.drafts.push({
      where: `Page ${line.page}`,
      isin: [...isins][0],
      symbol: '',
      exchange: '',
      schemeCode: '',
      name: (SCHEME_NAME.exec(schemeLine)?.[1] ?? '').trim().slice(0, 200),
      quantity: units,
      cost: cost !== null && cost > 0 ? paise(cost) : null,
    });
  });
  return { found, unclear };
}

const CHECK_NOTE = 'PDFs have no real columns, so check each quantity and cost against your statement.';

export function readPdfLines(lines: readonly Line[]): FileHoldings {
  if (lines.some((line) => CLOSING.test(lineText(line)))) {
    const { found, unclear } = readFundStatement(lines);
    const notes = [CHECK_NOTE];
    if (unclear > 0) {
      notes.push(`${unclear} ${unclear === 1 ? 'fund' : 'funds'} in the statement had no clear ISIN and ${unclear === 1 ? 'was' : 'were'} left out. Add ${unclear === 1 ? 'it' : 'them'} from another file.`);
    }
    // A demat statement can carry both: funds with a closing balance, and shares in a table.
    const tables = readTables(lines);
    const known = new Set(found.drafts.map((d) => d.isin));
    tables.drafts = tables.drafts.filter((d) => !known.has(d.isin));
    if (found.drafts.length + tables.drafts.length + found.nothingHeld > 0) return finish([found, tables], notes);
  }
  const tables = readTables(lines);
  if (tables.drafts.length > 0 || tables.nothingHeld > 0) return finish([tables], [CHECK_NOTE]);
  throw new ReadProblem(lines.some((l) => l.cells.some((c) => isTradeHeading(c.text))) ? 'transactions' : 'no_table');
}
