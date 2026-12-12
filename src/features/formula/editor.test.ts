import { describe, expect, it } from 'vitest';
import type { SavedFormula } from '../../lib/prefs/schema';
import { applySuggestion, duplicateOf, errorSnippet, formulaLabel, highlight, normalizeName, suggestionsAt, MAX_LABEL_LENGTH } from './editor';

describe('highlight', () => {
  it('splits a formula into parts that put back the very same text, whatever it holds', () => {
    for (const src of ['(close - sma(close,50)) / atr(14)', 'clse + $ 1.5.2', '  \t', '', 'close − 1', 'x >= .5 != 3']) {
      expect(highlight(src).map((p) => p.text).join('')).toBe(src);
    }
  });

  it('names what each part is', () => {
    expect(highlight('sma(close, 50) > 1.5 * foo').filter((p) => p.kind !== 'space')).toEqual([
      { text: 'sma', kind: 'function' },
      { text: '(', kind: 'punct' },
      { text: 'close', kind: 'field' },
      { text: ',', kind: 'punct' },
      { text: '50', kind: 'number' },
      { text: ')', kind: 'punct' },
      { text: '>', kind: 'op' },
      { text: '1.5', kind: 'number' },
      { text: '*', kind: 'op' },
      { text: 'foo', kind: 'name' },
    ]);
  });

  it('colours the two-character comparisons and the typographic minus as operators', () => {
    expect(highlight('a>=b−c').map((p) => p.kind)).toEqual(['name', 'op', 'name', 'op', 'name']);
  });
});

describe('suggestionsAt', () => {
  it('offers the fields and functions that start with the word before the caret, fields first', () => {
    const { items, start, end } = suggestionsAt('d', 1);
    expect(items.map((i) => i.name)).toEqual(['delivery_pct']);
    expect([start, end]).toEqual([0, 1]);
    expect(suggestionsAt('s', 1).items.map((i) => i.name)).toEqual(['sma', 'stdev', 'sum', 'sqrt']);
    expect(suggestionsAt('s', 1).items.map((i) => i.kind)).toEqual(['function', 'function', 'function', 'function']);
    expect(suggestionsAt('c', 1).items.map((i) => i.name)).toEqual(['close', 'change']);
  });

  it('ignores case, and works in the middle of a formula', () => {
    expect(suggestionsAt('1 + CL', 6).items.map((i) => i.name)).toEqual(['close']);
    const mid = suggestionsAt('sma(hi, 5)', 6);
    expect(mid.items.map((i) => i.name)).toEqual(['high', 'highest']);
    expect([mid.start, mid.end]).toEqual([4, 6]);
  });

  it('offers nothing after an operator or a number, or when the word is already whole and alone', () => {
    expect(suggestionsAt('close + ', 8).items).toEqual([]);
    expect(suggestionsAt('20', 2).items).toEqual([]);
    expect(suggestionsAt('close', 5).items).toEqual([]);
    expect(suggestionsAt('zzz', 3).items).toEqual([]);
  });

  it('keeps a whole word that is also the start of another', () => {
    expect(suggestionsAt('sum', 3).items).toEqual([]);
    expect(suggestionsAt('low', 3).items.map((i) => i.name)).toEqual(['low', 'lowest']);
  });

  it('says what each is: the signature of a function, a few words for a field', () => {
    const [sma] = suggestionsAt('sm', 2).items;
    expect(sma).toMatchObject({ name: 'sma', kind: 'function', detail: 'sma(series, length)' });
    expect(suggestionsAt('nif', 3).items[0]).toMatchObject({ name: 'nifty', kind: 'field', detail: 'Nifty 50 close on the same date' });
  });
});

describe('applySuggestion', () => {
  it('replaces the word, puts an opening bracket after a function, and leaves the caret after it', () => {
    const at = suggestionsAt('1 + sm', 6);
    const sma = at.items[0];
    expect(applySuggestion('1 + sm', at, sma)).toEqual({ text: '1 + sma(', caret: 8 });
    const close = suggestionsAt('cl + 1', 2);
    expect(applySuggestion('cl + 1', close, close.items[0])).toEqual({ text: 'close + 1', caret: 5 });
  });

  it('does not add a second bracket when one is already there', () => {
    const at = suggestionsAt('sm(close, 5)', 2);
    expect(applySuggestion('sm(close, 5)', at, at.items[0])).toEqual({ text: 'sma(close, 5)', caret: 4 });
  });
});

describe('errorSnippet', () => {
  it('puts the caret under the 1-based character', () => {
    expect(errorSnippet('clse + 1', 1)).toEqual({ text: 'clse + 1', offset: 0 });
    expect(errorSnippet('close + )', 9)).toEqual({ text: 'close + )', offset: 8 });
  });

  it('puts the caret one past the end for an unfinished formula', () => {
    expect(errorSnippet('close +', 8)).toEqual({ text: 'close +', offset: 7 });
  });

  it('shows the part around a long formula, with an ellipsis where it was cut', () => {
    const src = `${'close + '.repeat(20)}clse`;
    const pos = src.indexOf('clse') + 1;
    const { text, offset } = errorSnippet(src, pos);
    expect(text.length).toBeLessThanOrEqual(50);
    expect(text.startsWith('…')).toBe(true);
    expect(text.slice(offset, offset + 4)).toBe('clse');
  });

  it('shows a line break as a space, so the caret stays under its character', () => {
    expect(errorSnippet('close +\n)', 9)).toEqual({ text: 'close + )', offset: 8 });
  });
});

describe('names', () => {
  const saved: SavedFormula[] = [{ name: 'Momentum  gap', expr: 'close', plotIn: 'own', color: '#6e9bd1', width: 1, style: 'line' }];

  it('trims a name and folds the runs of spaces inside it', () => {
    expect(normalizeName('  Momentum \t gap  ')).toBe('Momentum gap');
  });

  it('finds a formula with the same name, ignoring case and the spaces around and inside it', () => {
    expect(duplicateOf(saved, ' momentum GAP ')?.name).toBe('Momentum  gap');
    expect(duplicateOf(saved, 'Momentum')).toBeUndefined();
  });
});

describe('formulaLabel', () => {
  it('is the name when there is one, and the expression when there is not', () => {
    expect(formulaLabel('  Gap  to  average ', 'close')).toBe('Gap to average');
    expect(formulaLabel('', '  close  -  open ')).toBe('close - open');
    expect(formulaLabel('   ', 'close')).toBe('close');
  });

  it('cuts a long expression short with an ellipsis, and never a name', () => {
    const long = 'close + close + close + close + close + close + close';
    const label = formulaLabel('', long);
    expect(label.length).toBeLessThanOrEqual(MAX_LABEL_LENGTH);
    expect(label.endsWith('…')).toBe(true);
    expect(long.startsWith(label.slice(0, -1))).toBe(true);
    expect(formulaLabel('x'.repeat(40), long)).toBe('x'.repeat(40));
    expect(formulaLabel('', 'close + open')).toBe('close + open');
  });
});
