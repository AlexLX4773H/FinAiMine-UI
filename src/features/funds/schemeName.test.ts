import { describe, expect, it } from 'vitest';
import { schemeName } from './schemeName';

describe('schemeName', () => {
  it('holds the space before each " - " so a line never starts with the hyphen', () => {
    expect(schemeName('Axis Bluechip Fund - Direct Plan - Growth')).toBe('Axis Bluechip Fund\u00a0- Direct Plan\u00a0- Growth');
  });

  it('leaves a name without the pattern, and a hyphen inside a word, as they are', () => {
    expect(schemeName('Nifty 50 Index-Fund')).toBe('Nifty 50 Index-Fund');
    expect(schemeName('')).toBe('');
  });
});
