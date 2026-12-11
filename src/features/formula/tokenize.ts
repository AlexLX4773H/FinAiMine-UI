import { FormulaError } from './errors';

export type TokenType = 'number' | 'ident' | 'op' | 'eof';

export interface Token {
  type: TokenType;
  /** The source text of the token; empty for `eof`. */
  text: string;
  /** Set for numbers. */
  value?: number;
  /** 1-based character position; `eof` sits one past the last character. */
  pos: number;
}

const TWO_CHAR_OPS = ['>=', '<=', '==', '!='];
const ONE_CHAR_OPS = '+-*/^(),><';

/** U+2212, the minus the interface displays. */
const MINUS_SIGN = '\u2212';

const isDigit = (c: string) => c >= '0' && c <= '9';
const isIdentStart = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
const isIdentPart = (c: string) => isIdentStart(c) || isDigit(c);

/** Quotes a character; anything but printable ASCII also gets its code point, so invisible ones can be told apart. */
function describeChar(codePoint: number): string {
  const ch = String.fromCodePoint(codePoint);
  if (codePoint >= 0x21 && codePoint <= 0x7e) return `'${ch}'`;
  const hex = codePoint.toString(16).toUpperCase().padStart(4, '0');
  return `'${ch}' (U+${hex})`;
}

/**
 * Splits a formula into tokens. Numbers are plain decimals (`20`, `0.5`,
 * `.5`) with no exponent. Identifiers keep their case, so `Close` is not
 * `close`.
 */
export function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < src.length) {
    const c = src[i];

    if (/\s/.test(c)) {
      i++;
      continue;
    }

    const pos = i + 1;

    if (isDigit(c) || (c === '.' && isDigit(src[i + 1] ?? ''))) {
      let j = i;
      while (isDigit(src[j] ?? '')) j++;
      if (src[j] === '.' && isDigit(src[j + 1] ?? '')) {
        j++;
        while (isDigit(src[j] ?? '')) j++;
      }
      const next = src[j] ?? '';
      if (isIdentStart(next)) {
        throw new FormulaError(`Unexpected '${next}' at character ${j + 1}.`, j + 1);
      }
      const text = src.slice(i, j);
      const value = Number(text);
      if (!Number.isFinite(value)) {
        throw new FormulaError(`Number at character ${pos} is too large.`, pos);
      }
      tokens.push({ type: 'number', text, value, pos });
      i = j;
      continue;
    }

    if (isIdentStart(c)) {
      let j = i + 1;
      while (isIdentPart(src[j] ?? '')) j++;
      tokens.push({ type: 'ident', text: src.slice(i, j), pos });
      i = j;
      continue;
    }

    const two = src.slice(i, i + 2);
    if (TWO_CHAR_OPS.includes(two)) {
      tokens.push({ type: 'op', text: two, pos });
      i += 2;
      continue;
    }

    if (c === MINUS_SIGN) {
      tokens.push({ type: 'op', text: '-', pos });
      i++;
      continue;
    }

    if (ONE_CHAR_OPS.includes(c)) {
      tokens.push({ type: 'op', text: c, pos });
      i++;
      continue;
    }

    throw new FormulaError(`Unexpected ${describeChar(src.codePointAt(i) ?? 0)} at character ${pos}.`, pos);
  }

  tokens.push({ type: 'eof', text: '', pos: src.length + 1 });
  return tokens;
}
