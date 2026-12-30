import { describe, expect, it } from 'vitest';
import { COUNTRIES } from '../app/country/country';
import { moneyFor } from './money';

const MINUS = '\u2212';
const MISSING = [null, undefined, NaN, Infinity, -Infinity] as const;

describe('moneyFor', () => {
  describe('India', () => {
    const m = moneyFor(COUNTRIES.in);

    it('keeps existing Indian outputs unchanged', () => {
      expect(m.price(1285.5)).toBe('₹1,285.50');
      expect(m.price(123456.78)).toBe('₹1,23,456.78');
      expect(m.signed(-3)).toBe(`${MINUS}₹3.00`);
      expect(m.signed(1240)).toBe('+₹1,240.00');
      expect(m.big(1.9845e13)).toBe('₹19,84,500 Cr');
      expect(m.big(4260000)).toBe('₹42.6 L');
      expect(m.shares(12400000)).toBe('1.24 Cr');
      expect(m.shares(3850000)).toBe('38.5 L');
      expect(m.num(1234567)).toBe('12,34,567');
      expect(m.level(124310.4)).toBe('1,24,310.40');
      expect(m.pct(12345.678)).toBe('+12,345.68%');
      expect(m.pts(-1234.5, 1)).toBe(`${MINUS}1,234.5 pts`);
    });
  });

  describe('United States', () => {
    const m = moneyFor(COUNTRIES.us);

    it('returns em dash for missing values', () => {
      for (const v of MISSING) {
        expect(m.price(v)).toBe('\u2014');
        expect(m.signed(v)).toBe('\u2014');
        expect(m.big(v)).toBe('\u2014');
        expect(m.shares(v)).toBe('\u2014');
        expect(m.num(v)).toBe('\u2014');
        expect(m.signedNum(v)).toBe('\u2014');
        expect(m.level(v)).toBe('\u2014');
        expect(m.pct(v)).toBe('\u2014');
        expect(m.pts(v)).toBe('\u2014');
      }
    });

    it('formats prices and signed amounts in dollars with US grouping', () => {
      expect(m.price(1285.5)).toBe('$1,285.50');
      expect(m.price(123456.78)).toBe('$123,456.78');
      expect(m.price(1285.5, 0)).toBe('$1,286');
      expect(m.price(-1285.5)).toBe(`${MINUS}$1,285.50`);
      expect(m.price(-0.001)).toBe('$0.00');
      expect(m.signed(-3)).toBe(`${MINUS}$3.00`);
      expect(m.signed(3)).toBe('+$3.00');
      expect(m.signed(0)).toBe('$0.00');
      expect(m.signed(-0.004)).toBe('$0.00');
    });

    it('formats big dollar amounts with M, B, T and rounded boundary promotion', () => {
      expect(m.big(4990351441920)).toBe('$4.99T');
      expect(m.big(999999999)).toBe('$1.00B');
      expect(m.big(999994)).toBe('$999,994.00');
      expect(m.big(999999.999)).toBe('$1.00M');
      expect(m.big(999999999999)).toBe('$1.00T');
      expect(m.big(99.995e6)).toBe('$100.0M');
      expect(m.big(123.45e9)).toBe('$123.5B');
      expect(m.big(1234e12)).toBe('$1,234T');
      expect(m.big(999.95e12)).toBe('$1,000T');
      expect(m.big(-4990351441920)).toBe(`${MINUS}$4.99T`);
      expect(m.big(-999999999)).toBe(`${MINUS}$1.00B`);
      expect(m.big(0)).toBe('$0.00');
      expect(m.big(-0.001)).toBe('$0.00');
    });

    it('formats US share counts with K, M, B, T and rounded boundary promotion', () => {
      expect(m.shares(12294000000)).toBe('12.29B');
      expect(m.shares(999)).toBe('999');
      expect(m.shares(999.6)).toBe('1.00K');
      expect(m.shares(1000)).toBe('1.00K');
      expect(m.shares(125400)).toBe('125.4K');
      expect(m.shares(999999)).toBe('1.00M');
      expect(m.shares(999999999)).toBe('1.00B');
      expect(m.shares(-12294000000)).toBe(`${MINUS}12.29B`);
      expect(m.shares(0)).toBe('0');
      expect(m.shares(-0.4)).toBe('0');
    });

    it('groups plain numbers, levels, pct and pts in en-US', () => {
      expect(m.num(100000)).toBe('100,000');
      expect(m.num(1234567.89, 2)).toBe('1,234,567.89');
      expect(m.signedNum(-100000, 1)).toBe(`${MINUS}100,000.0`);
      expect(m.level(100000.5)).toBe('100,000.50');
      expect(m.pct(12345.678)).toBe('+12,345.68%');
      expect(m.pts(-1234.5, 1)).toBe(`${MINUS}1,234.5 pts`);
    });
  });
});
