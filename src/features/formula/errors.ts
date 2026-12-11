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

export const LENGTH_MESSAGE = 'Length must be a whole number from 1 to 500.';
export const TOO_LONG_MESSAGE = 'Formulas are limited to 500 characters.';
export const TOO_DEEP_MESSAGE = 'Formula is nested too deeply.';
