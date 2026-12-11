/**
 * A problem in a formula the user typed. `pos` is the 1-based character
 * position the editor should put its caret at; the end of the text is
 * `length + 1`.
 */
export class FormulaError extends Error {
  readonly pos: number;

  constructor(message: string, pos: number) {
    super(message);
    this.name = 'FormulaError';
    this.pos = pos;
  }
}

export const MAX_FORMULA_LENGTH = 500;
export const MAX_NESTING_DEPTH = 64;

/** The largest n a window function accepts. */
export const MAX_LENGTH_ARG = 500;

export const LENGTH_MESSAGE = `Length must be a whole number from 1 to ${MAX_LENGTH_ARG}.`;
export const TOO_LONG_MESSAGE = `Formulas are limited to ${MAX_FORMULA_LENGTH} characters.`;
export const TOO_DEEP_MESSAGE = 'Formula is nested too deeply.';
