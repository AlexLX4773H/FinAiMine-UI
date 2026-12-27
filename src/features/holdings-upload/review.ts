// What a person confirms before anything is saved: the rows of their file, each with the instrument it was matched to.

import type { HoldingInput, MatchCandidate, MatchQuery, MatchReason, MatchResponse, TrackingState } from '../../data/contract';
import { readNumber } from '../holdings-file/numbers';
import type { FileProblem, FileRow } from '../holdings-file/types';
import { isSensibleQuantity, isValidIsin, looksLikeAccountId, looksLikeClientCode, MAX_SENSIBLE_QUANTITY, normaliseExchange } from './privacy';

export type UploadMode = 'portfolio' | 'tracking';

export interface ReviewRow {
  file: FileRow;
  candidates: MatchCandidate[];
  /** Why the person has to look at it, or null when an ISIN, a code or a symbol settled it. */
  doubt: MatchReason | null;
  /** The chosen candidate's key, or empty while none is chosen. */
  key: string;
  include: boolean;
  /** As typed. */
  quantity: string;
  cost: string;
}

export interface UnmatchedRow {
  file: FileRow;
  reason: MatchReason;
}

export const REASONS: Record<MatchReason, string> = {
  bad_isin: 'Its ISIN is not valid. It may be cut off in the file.',
  foreign: 'Not an Indian security.',
  partly_paid: 'Partly paid shares are not supported.',
  bond: 'Bonds, gold bonds and government securities are not supported.',
  not_listed: 'Not in the NSE, BSE or AMFI lists. It may be delisted, merged or renamed.',
  name_only: 'Only a name to go by.',
};

export const PROBLEMS: Record<FileProblem, string> = {
  type: "That type of file can't be read. Use CSV, Excel or PDF.",
  too_large: 'That file is over 10 MB. Export only your holdings.',
  broken: "That file couldn't be opened. Download it again, or export it as CSV or Excel.",
  workbook_password: 'That workbook has a password. Save a copy without one and upload the copy.',
  no_text: 'That PDF is a scan, so there is no text to read. Export your holdings as CSV or Excel.',
  too_long: 'That PDF has more than 60 pages. Export only your holdings, or use CSV or Excel.',
  transactions: 'That file lists trades, not holdings. Export your holdings instead.',
  no_table: 'No holdings were found in that file. It needs a heading row with a stock, symbol or ISIN column and a quantity column.',
  too_many_rows: 'That file has more than 500 holdings. Split it into smaller files.',
  timeout: 'Reading that file took too long. Export your holdings as CSV or Excel.',
};

export const TRACKING_LABELS: Record<TrackingState, string> = {
  configured: 'Tracked',
  pending: 'Requested',
  on_hold: 'On hold',
  rejected: 'Rejected',
  none: 'Not tracked',
  unknown: 'Not known',
};

/**
 * Only what is needed to identify each row leaves the browser: no quantity and no cost. A valid ISIN goes with its safe
 * symbol (a split changes the ISIN, not the symbol), a scheme code goes alone, and a symbol goes with the name because
 * some brokers use symbols of their own. A name is sent only from a row with a sensible quantity. An invalid ISIN marks the row locally as `bad_isin` and sends nothing for it.
 * Exchange is limited to NSE/BSE. Any symbol or name that looks like an account identifier is dropped before sending.
 */
export function toQueries(rows: readonly FileRow[]): MatchQuery[] {
  const out: MatchQuery[] = [];
  for (const r of rows) {
    if (r.isin && !isValidIsin(r.isin)) continue;
    const isin = r.isin ? r.isin.trim().toUpperCase() : '';
    if (!isin && r.schemeCode) {
      out.push({ row: r.row, scheme_code: r.schemeCode });
      continue;
    }
    const symbol = r.symbol && !looksLikeAccountId(r.symbol) && !looksLikeClientCode(r.symbol) ? r.symbol : '';
    const exchange = symbol ? normaliseExchange(r.exchange) : '';
    const name = !isin && r.name && !looksLikeAccountId(r.name) && isSensibleQuantity(r.quantity) ? r.name : '';
    if (!isin && !symbol && !name) continue;
    out.push({
      row: r.row,
      ...(isin && { isin }),
      ...(symbol && { symbol }),
      ...(exchange && { exchange }),
      ...(name && { name }),
    });
  }
  return out;
}

export function buildReview(rows: readonly FileRow[], answer: MatchResponse): { rows: ReviewRow[]; unmatched: UnmatchedRow[] } {
  const byRow = new Map(answer.rows.map((r) => [r.row, r]));
  const review: ReviewRow[] = [];
  const unmatched: UnmatchedRow[] = [];
  for (const file of rows) {
    if (file.isin && !isValidIsin(file.isin)) {
      unmatched.push({ file, reason: 'bad_isin' });
      continue;
    }
    const match = byRow.get(file.row);
    if (!match || match.status === 'unmatched' || match.candidates.length === 0) {
      unmatched.push({ file, reason: match?.reason ?? 'not_listed' });
      continue;
    }
    const settled = match.status === 'matched';
    const key = settled || match.exact ? match.candidates[0].key : '';
    review.push({
      file,
      candidates: match.candidates,
      doubt: settled ? null : match.reason ?? 'name_only',
      key,
      include: key !== '',
      quantity: file.quantity === null ? '' : String(file.quantity),
      cost: file.cost === null ? '' : String(file.cost),
    });
  }
  // What needs a look comes first.
  review.sort((a, b) => Number(a.doubt === null) - Number(b.doubt === null) || a.file.row - b.file.row);
  return { rows: review, unmatched };
}

export const chosen = (row: ReviewRow): MatchCandidate | undefined => row.candidates.find((c) => c.key === row.key);
export const isPicked = (row: ReviewRow): boolean => row.include && row.key !== '';

export function quantityTooLarge(row: ReviewRow): boolean {
  const value = readNumber(row.quantity);
  return value !== null && value >= MAX_SENSIBLE_QUANTITY;
}

export function badQuantity(row: ReviewRow): boolean {
  const value = readNumber(row.quantity);
  return value === null || value <= 0 || value >= MAX_SENSIBLE_QUANTITY;
}

export function badCost(row: ReviewRow): boolean {
  if (row.cost.trim() === '') return false;
  const value = readNumber(row.cost);
  return value === null || value < 0;
}

/** The picked rows as holdings. Rows of one instrument are added up; its cost is known only when every row's is. */
export function toHoldings(rows: readonly ReviewRow[]): HoldingInput[] {
  const byKey = new Map<string, HoldingInput>();
  for (const row of rows.filter(isPicked)) {
    const quantity = readNumber(row.quantity) ?? 0;
    const cost = readNumber(row.cost);
    const known = byKey.get(row.key);
    byKey.set(row.key, {
      key: row.key,
      quantity: round((known?.quantity ?? 0) + quantity),
      cost: cost === null || known?.cost === null ? null : round((known?.cost ?? 0) + cost),
    });
  }
  return [...byKey.values()];
}

/** Adding decimals leaves a tail (0.1 + 0.2); eight places is more than any fund uses. */
const round = (value: number) => Number(value.toFixed(8));

/** Keys that more than one picked row has. */
export function repeatedKeys(rows: readonly ReviewRow[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { key } of rows.filter(isPicked)) (seen.has(key) ? repeated : seen).add(key);
  return repeated;
}

/** Picked instruments nobody has asked to track yet. */
export function untracked(rows: readonly ReviewRow[]): string[] {
  return [...new Set(rows.filter((r) => isPicked(r) && chosen(r)?.tracking === 'none').map((r) => r.key))];
}
