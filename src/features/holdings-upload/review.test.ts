import { describe, expect, it } from 'vitest';
import type { MatchCandidate, MatchedRow } from '../../data/contract';
import type { FileRow } from '../holdings-file/types';
import { badCost, badQuantity, buildReview, freshName, repeatedKeys, toHoldings, toQueries, untracked } from './review';

const file = (row: number, patch: Partial<FileRow> = {}): FileRow => ({
  row, where: `Row ${row}`, isin: '', symbol: '', exchange: '', schemeCode: '', name: '', quantity: 1, cost: null, ...patch,
});
const candidate = (key: string, tracking: MatchCandidate['tracking'] = 'none'): MatchCandidate => ({
  key, type: 'EQUITY', name: `${key} Ltd`, symbol: key, scheme_code: null, exchange: 'NSE', tracking,
});
const matched = (row: number, key: string, tracking?: MatchCandidate['tracking']): MatchedRow => ({
  row, status: 'matched', reason: null, exact: false, candidates: [candidate(key, tracking)],
});
const review = (files: FileRow[], rows: MatchedRow[]) => buildReview(files, { lists_date: null, rows });

describe('what is sent to be matched', () => {
  it('never holds a quantity or a cost, and a name only when nothing better is there', () => {
    const sent = toQueries([
      file(1, { isin: 'INE002A01018', name: 'Reliance', symbol: 'RELIANCE', quantity: 987654, cost: 123456 }),
      file(2, { name: 'Some Fund' }),
    ]);
    expect(sent).toEqual([{ row: 1, isin: 'INE002A01018', symbol: 'RELIANCE' }, { row: 2, name: 'Some Fund' }]);
  });
});

describe('the review', () => {
  it('puts doubtful rows first, picks one only when its name is exactly the same, and lists what cannot be used', () => {
    const { rows, unmatched } = review(
      [file(1), file(2), file(3), file(4)],
      [
        matched(1, 'A'),
        { row: 2, status: 'choose', reason: 'name_only', exact: false, candidates: [candidate('B'), candidate('C')] },
        { row: 3, status: 'choose', reason: 'name_only', exact: true, candidates: [candidate('D')] },
        { row: 4, status: 'unmatched', reason: 'bond', exact: false, candidates: [] },
      ],
    );
    expect(rows.map((r) => [r.file.row, r.key, r.include])).toEqual([[2, '', false], [3, 'D', true], [1, 'A', true]]);
    expect(unmatched).toEqual([{ file: file(4), reason: 'bond' }]);
  });

  it('adds up rows of one instrument, and knows its cost only when every row does', () => {
    const { rows } = review(
      [file(1, { quantity: 0.1, cost: 10 }), file(2, { quantity: 0.2, cost: 20 }), file(3, { quantity: 5, cost: 50 }), file(4, { quantity: 5 })],
      [matched(1, 'A'), matched(2, 'A'), matched(3, 'B'), matched(4, 'B')],
    );
    expect(toHoldings(rows)).toEqual([{ key: 'A', quantity: 0.3, cost: 30 }, { key: 'B', quantity: 10, cost: null }]);
    expect([...repeatedKeys(rows)]).toEqual(['A', 'B']);
  });

  it('leaves out what was unticked, and asks to track only what nobody asked for', () => {
    const { rows } = review([file(1), file(2), file(3)], [matched(1, 'A'), matched(2, 'B', 'configured'), matched(3, 'C')]);
    rows[2].include = false;
    expect(toHoldings(rows).map((h) => h.key)).toEqual(['A', 'B']);
    expect(untracked(rows)).toEqual(['A']);
  });

  it('checks what was typed', () => {
    const [row] = review([file(1)], [matched(1, 'A')]).rows;
    expect(['', '0', '-1', 'ten'].map((quantity) => badQuantity({ ...row, quantity }))).toEqual([true, true, true, true]);
    expect(badQuantity({ ...row, quantity: '1,234.5' })).toBe(false);
    expect(['', ' ', '0', '1,00,000'].map((cost) => badCost({ ...row, cost }))).toEqual([false, false, false, false]);
    expect(['-5', 'free'].map((cost) => badCost({ ...row, cost }))).toEqual([true, true]);
  });

  it('suggests a free name', () => {
    expect(freshName([])).toBe('My portfolio');
    expect(freshName(['MY PORTFOLIO', 'Portfolio 2'])).toBe('Portfolio 3');
  });
});
