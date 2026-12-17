import { describe, expect, it } from 'vitest';
import { historyLength } from './history';

describe('historyLength', () => {
  it('counts whole calendar months, in years and months', () => {
    expect(historyLength('2021-02-01', '2026-12-08')).toBe('5 years 10 months');
    expect(historyLength('2023-12-08', '2026-12-08')).toBe('3 years');
    expect(historyLength('2025-12-08', '2026-12-08')).toBe('1 year');
    expect(historyLength('2025-01-31', '2026-12-08')).toBe('1 year 10 months');
    expect(historyLength('2026-01-08', '2026-12-08')).toBe('11 months');
    expect(historyLength('2026-11-08', '2026-12-08')).toBe('1 month');
  });

  it('says days when it is under a month', () => {
    expect(historyLength('2026-12-01', '2026-12-08')).toBe('7 days');
    expect(historyLength('2026-12-07', '2026-12-08')).toBe('1 day');
    expect(historyLength('2026-11-09', '2026-12-08')).toBe('29 days');
  });
});
