import { COUNTRIES, type Country } from '../../app/country/country';
import { FormulaError, MAX_FORMULA_LENGTH, TOO_LONG_MESSAGE } from './errors';
import { evaluate } from './evaluate';
import type { SeriesData } from './functions';
import { parse } from './parse';
import { tokenize } from './tokenize';

export { FormulaError } from './errors';
export { FUNCTIONS, SERIES_NAMES } from './functions';
export type { FunctionSpec, SeriesData, SeriesName } from './functions';
export { evaluate } from './evaluate';
export { parse } from './parse';
export { tokenize } from './tokenize';

export type CompileResult =
  | { ok: true; run(data: SeriesData): (number | null)[] }
  | { ok: false; error: FormulaError };

/**
 * Checks a formula and, if it is valid, returns a runner for it. Never
 * throws for a bad formula; the error carries a message and the 1-based
 * character position to show it at.
 */
export function compile(src: string, country: Country = COUNTRIES.in): CompileResult {
  try {
    if (src.length > MAX_FORMULA_LENGTH) {
      throw new FormulaError(TOO_LONG_MESSAGE, MAX_FORMULA_LENGTH + 1);
    }
    const tree = parse(tokenize(src), country);
    return { ok: true, run: (data) => evaluate(tree, data) };
  } catch (error) {
    if (error instanceof FormulaError) return { ok: false, error };
    throw error;
  }
}
