import { describe, expect, it } from 'vitest';
import { searchHint } from './shortcutHint';

describe('searchHint', () => {
  it('is ⌘K on Apple platforms', () => {
    for (const platform of ['MacIntel', 'macOS', 'iPhone', 'iPad']) expect(searchHint(platform)).toBe('\u2318K');
  });

  it('is Ctrl K everywhere else', () => {
    for (const platform of ['Win32', 'Windows', 'Linux x86_64', 'Android', '']) expect(searchHint(platform)).toBe('Ctrl K');
  });
});
