import { describe, expect, it } from 'vitest';
import type { MatchCandidate, MatchedRow } from '../../data/contract';
import type { FileRow } from '../holdings-file/types';
import {
  ACCOUNT_ID_MESSAGE,
  DUPLICATE_NAME_MESSAGE,
  EMPTY_NAME_MESSAGE,
  isSensibleQuantity,
  isValidIsin,
  LONG_NAME_MESSAGE,
  looksLikeAccountId,
  normaliseExchange,
  RESERVED_NAME_MESSAGE,
  validatePortfolioName,
} from './privacy';
import { badCost, badQuantity, buildReview, quantityTooLarge, repeatedKeys, toHoldings, toQueries, untracked } from './review';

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

const REFUSED_NAMES = [
  'Demat ID: AB1234',
  'ClientID: AB1234',
  'DPID: IN302456',
  'BOID: 12345678',
  'Folio No: 38192273',
  'Account ID: 12345678',
  'UCC AZ394821',
  'PAN ABCDE1234F',
  'Client Code-9988',
  'Holder: Astra Canarini',
  'Demat Account: 1234',
  'Account Number = 4455',
  'A/C #1234',
  'ABCDE1234F',
  'person@example.com',
  '123456789',
  '123-456-7890',
];

const ALLOWED_NAMES = [
  'Demat',
  'My demat account',
  'Demat account long term',
  'Pan India picks',
  'Groww, long term',
  'Zerodha 2026',
  'Folio',
  'Account 2',
  'Retirement 2045',
  'Client work savings',
  'Groww 2026-12-26',
  'HDFC account',
];

describe('privacy checks and portfolio names', () => {
  it.each(REFUSED_NAMES)('refuses identifier-bearing name %s', (name) => {
    expect(looksLikeAccountId(name)).toBe(true);
    expect(validatePortfolioName(name, [])).toBe(ACCOUNT_ID_MESSAGE);
  });

  it.each(ALLOWED_NAMES)('allows normal portfolio name %s', (name) => {
    expect(looksLikeAccountId(name)).toBe(false);
    expect(validatePortfolioName(name, [])).toBeNull();
  });

  it('validates ISIN shape and check digit, exchanges and sensible quantities', () => {
    expect(isValidIsin('INE002A01018')).toBe(true);
    expect(isValidIsin('INE009A01021')).toBe(true);
    expect(isValidIsin('INF204KB14I2')).toBe(true);
    expect(isValidIsin('IN0020200013')).toBe(true);
    expect(isValidIsin('IN3012345678')).toBe(false);
    expect(isValidIsin('INE002A01019')).toBe(false);
    expect(isValidIsin('SHORT')).toBe(false);

    expect(normaliseExchange('NSE')).toBe('NSE');
    expect(normaliseExchange('nse eq')).toBe('NSE');
    expect(normaliseExchange('BSE_EQ')).toBe('BSE');
    expect(normaliseExchange('ABCDE1234F')).toBe('');
    expect(normaliseExchange('OTHER')).toBe('');

    expect(isSensibleQuantity(10)).toBe(true);
    expect(isSensibleQuantity(999_999_999)).toBe(true);
    expect(isSensibleQuantity(1_000_000_000)).toBe(false);
    expect(isSensibleQuantity(null)).toBe(false);
    expect(isSensibleQuantity(0)).toBe(false);
    expect(isSensibleQuantity(-5)).toBe(false);
  });

  it('validates empty, length, reserved and duplicate portfolio names', () => {
    expect(validatePortfolioName('', [])).toBe(EMPTY_NAME_MESSAGE);
    expect(validatePortfolioName('   ', [])).toBe(EMPTY_NAME_MESSAGE);
    expect(validatePortfolioName('a'.repeat(61), [])).toBe(LONG_NAME_MESSAGE);
    expect(validatePortfolioName('a'.repeat(60), [])).toBeNull();
    expect(validatePortfolioName('All portfolios', [])).toBe(RESERVED_NAME_MESSAGE);
    expect(validatePortfolioName('  all   PORTFOLIOS ', [])).toBe(RESERVED_NAME_MESSAGE);
    expect(validatePortfolioName('Long Term', ['long term'])).toBe(DUPLICATE_NAME_MESSAGE);
  });
});

describe('what is sent to be matched', () => {
  it('sends only the strongest code (ISIN, scheme_code, or symbol), never the name alongside a code', () => {
    const sent = toQueries([
      file(1, { isin: 'INE002A01018', name: 'Reliance', symbol: 'RELIANCE', exchange: 'NSE EQ', quantity: 987654, cost: 123456 }),
      file(2, { schemeCode: '120503', name: 'Axis Bluechip Fund', quantity: 10 }),
      file(3, { symbol: 'TCS', name: 'Tata Consultancy Services', exchange: 'NSE', quantity: 4 }),
      file(4, { name: 'Some Fund', quantity: 10 }),
    ]);
    expect(sent).toEqual([
      { row: 1, isin: 'INE002A01018', symbol: 'RELIANCE', exchange: 'NSE' },
      { row: 2, scheme_code: '120503' },
      { row: 3, symbol: 'TCS', exchange: 'NSE', name: 'Tata Consultancy Services' },
      { row: 4, name: 'Some Fund' },
    ]);
  });

  it('drops invalid ISINs, unsafe exchanges, name-only rows without sensible quantity and account identifiers', () => {
    const sent = toQueries([
      file(1, { isin: 'INE002A01018', symbol: '1234567890', exchange: 'ABCDE1234F' }),
      file(2, { symbol: 'ABCDE1234F', name: 'Safe Fund Name', quantity: 5 }),
      file(3, { name: 'person@example.com', exchange: 'NSE' }),
      file(4, { symbol: '12345 67890', exchange: 'NSE' }),
      file(5, { name: 'Groww 2026-12-26 Fund', quantity: 2.5 }),
      file(6, { isin: 'IN3012345678', name: 'Should Not Send', symbol: 'TCS', quantity: 10 }),
      file(7, { name: 'No Quantity Name', quantity: null }),
      file(8, { name: 'Phone In Quantity', quantity: 1_234_567_890 }),
      file(9, { symbol: 'RELIANCE', quantity: null }),
      file(10, { isin: 'INE009A01021', symbol: 'AB452317' }),
      file(11, { symbol: 'AB1234' }),
      file(12, { symbol: 'EBBETF0430' }),
      file(13, { symbol: '500325' }),
      file(14, { symbol: '20MICRONS' }),
    ]);
    expect(sent).toEqual([
      { row: 1, isin: 'INE002A01018' },
      { row: 2, name: 'Safe Fund Name' },
      { row: 5, name: 'Groww 2026-12-26 Fund' },
      { row: 9, symbol: 'RELIANCE' },
      { row: 10, isin: 'INE009A01021' },
      { row: 12, symbol: 'EBBETF0430' },
      { row: 13, symbol: '500325' },
      { row: 14, symbol: '20MICRONS' },
    ]);
  });
});

describe('the review', () => {
  it('marks invalid ISIN rows locally as bad_isin without needing a server answer', () => {
    const { rows, unmatched } = review([file(1, { isin: 'IN3012345678', name: 'Bad Row', quantity: 1 })], []);
    expect(rows).toEqual([]);
    expect(unmatched).toEqual([{ file: file(1, { isin: 'IN3012345678', name: 'Bad Row', quantity: 1 }), reason: 'bad_isin' }]);
  });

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

  it('checks what was typed, rejecting quantities of 1,000,000,000 or more', () => {
    const [row] = review([file(1)], [matched(1, 'A')]).rows;
    expect(['', '0', '-1', 'ten', '1000000000', '1,234,567,890'].map((quantity) => badQuantity({ ...row, quantity }))).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(quantityTooLarge({ ...row, quantity: '1000000000' })).toBe(true);
    expect(quantityTooLarge({ ...row, quantity: '999999999' })).toBe(false);
    expect(badQuantity({ ...row, quantity: '1,234.5' })).toBe(false);
    expect(['', ' ', '0', '1,00,000'].map((cost) => badCost({ ...row, cost }))).toEqual([false, false, false, false]);
    expect(['-5', 'free'].map((cost) => badCost({ ...row, cost }))).toEqual([true, true]);
  });
});
