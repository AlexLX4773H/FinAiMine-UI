import { COUNTRIES, type Country } from '../../app/country/country';
import {
  FormulaError,
  LENGTH_MESSAGE,
  MAX_LENGTH_ARG,
  MAX_NESTING_DEPTH,
  TOO_DEEP_MESSAGE,
} from './errors';
import {
  FUNCTIONS,
  SERIES_NAMES,
  findFunction,
  resolveSeriesName,
  type FunctionSpec,
  type SeriesName,
} from './functions';
import { tokenize, type Token } from './tokenize';

export type BinaryOp = '+' | '-' | '*' | '/' | '^' | '>' | '<' | '>=' | '<=' | '==' | '!=';

export type Node =
  | { kind: 'num'; value: number; pos: number }
  | { kind: 'series'; name: SeriesName; pos: number }
  | { kind: 'neg'; arg: Node; pos: number }
  | { kind: 'binary'; op: BinaryOp; left: Node; right: Node; pos: number }
  | { kind: 'call'; name: string; args: Node[]; pos: number };

/**
 * Binding powers, low to high. `left` is how tightly an operator pulls the
 * expression on its left; the right side is parsed at `right`.
 * Comparisons, then + -, then * /, then unary minus, then ^ (right-assoc).
 */
const INFIX: Record<string, { left: number; right: number }> = {
  '>': { left: 1, right: 2 },
  '<': { left: 1, right: 2 },
  '>=': { left: 1, right: 2 },
  '<=': { left: 1, right: 2 },
  '==': { left: 1, right: 2 },
  '!=': { left: 1, right: 2 },
  '+': { left: 2, right: 3 },
  '-': { left: 2, right: 3 },
  '*': { left: 3, right: 4 },
  '/': { left: 3, right: 4 },
  '^': { left: 5, right: 5 },
};
/** Unary minus binds looser than ^, so -2^2 is -(2^2). */
const PREFIX_MINUS = 4;

/** Series first, then functions in table order. Breaks ties between equally close suggestions. */
const NAME_ORDER: readonly string[] = [...SERIES_NAMES, ...FUNCTIONS.map((f) => f.name)];

function nameOrderFor(country: Country): readonly string[] {
  const fields = SERIES_NAMES.filter((name) => (country.hasDelivery || name !== 'delivery_pct') && (country.indexField === 'nifty' || name !== 'nifty'));
  const shownFields = country.indexField === 'index' ? [...fields, 'index'] : fields;
  return [...shownFields, ...FUNCTIONS.map((f) => f.name)];
}

/** True when a formula expression references the given series field. */
export function usesSeries(src: string, target: SeriesName): boolean {
  try {
    return tokenize(src).some((tok) => tok.type === 'ident' && resolveSeriesName(tok.text) === target);
  } catch {
    return false;
  }
}

export function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = row;
  }
  return prev[b.length];
}

/** Letters the two strings share at the start. */
function commonPrefix(a: string, b: string): number {
  let k = 0;
  while (k < a.length && k < b.length && a[k] === b[k]) k++;
  return k;
}

/**
 * The closest known name within 2 edits, and fewer edits than the name has
 * letters (so a one-letter name suggests nothing). Among equally close names
 * the one sharing the longest start with the input wins, then the first in
 * series-then-function order.
 */
export function suggestName(name: string, country: Country = COUNTRIES.in): string | null {
  const candidates = country.id === 'in' ? NAME_ORDER : nameOrderFor(country);
  const limit = Math.min(2, name.length - 1);
  let best: string | null = null;
  let bestDistance = limit + 1;
  let bestPrefix = -1;
  for (const candidate of candidates) {
    const d = levenshtein(name, candidate);
    if (d > limit) continue;
    const prefix = commonPrefix(name, candidate);
    if (d < bestDistance || (d === bestDistance && prefix > bestPrefix)) {
      best = candidate;
      bestDistance = d;
      bestPrefix = prefix;
    }
  }
  return best;
}

function argumentCountError(fn: FunctionSpec, pos: number): FormulaError {
  const noun = fn.arity === 1 ? 'argument' : 'arguments';
  return new FormulaError(`${fn.name} needs ${fn.arity} ${noun}: ${fn.signature}.`, pos);
}

class Parser {
  private index = 0;
  private depth = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly country: Country = COUNTRIES.in,
  ) {}

  private get tok(): Token {
    return this.tokens[this.index];
  }

  private advance(): Token {
    const t = this.tokens[this.index];
    if (t.type !== 'eof') this.index++;
    return t;
  }

  private isOp(text: string): boolean {
    return this.tok.type === 'op' && this.tok.text === text;
  }

  private unexpected(t: Token): FormulaError {
    if (t.type === 'eof') return new FormulaError(`Expected a value at character ${t.pos}.`, t.pos);
    return new FormulaError(`Unexpected '${t.text}' at character ${t.pos}.`, t.pos);
  }

  parseFormula(): Node {
    const node = this.parseExpr(0);
    if (this.tok.type !== 'eof') throw this.unexpected(this.tok);
    return node;
  }

  private parseExpr(minBp: number): Node {
    this.depth++;
    try {
      if (this.depth - 1 > MAX_NESTING_DEPTH) {
        throw new FormulaError(TOO_DEEP_MESSAGE, this.tok.pos);
      }
      let left = this.parsePrefix();
      for (;;) {
        const t = this.tok;
        const bp = t.type === 'op' ? INFIX[t.text] : undefined;
        if (!bp || bp.left < minBp) break;
        this.advance();
        const right = this.parseExpr(bp.right);
        left = { kind: 'binary', op: t.text as BinaryOp, left, right, pos: t.pos };
      }
      return left;
    } finally {
      this.depth--;
    }
  }

  private parsePrefix(): Node {
    const t = this.advance();

    if (t.type === 'number') {
      return { kind: 'num', value: t.value as number, pos: t.pos };
    }

    if (t.type === 'op' && t.text === '-') {
      return { kind: 'neg', arg: this.parseExpr(PREFIX_MINUS), pos: t.pos };
    }

    if (t.type === 'op' && t.text === '(') {
      const inner = this.parseExpr(0);
      this.expectClose();
      return inner;
    }

    if (t.type === 'ident') return this.parseName(t);

    throw this.unexpected(t);
  }

  private expectClose(): void {
    if (!this.isOp(')')) {
      throw new FormulaError(`Expected ')' at character ${this.tok.pos}.`, this.tok.pos);
    }
    this.advance();
  }

  private parseName(t: Token): Node {
    const resolved = resolveSeriesName(t.text);
    if (resolved !== null) return { kind: 'series', name: resolved, pos: t.pos };

    const fn = findFunction(t.text);
    if (!fn) {
      const best = suggestName(t.text, this.country);
      const hint = best ? ` Did you mean ${best}?` : '';
      throw new FormulaError(`Unknown name '${t.text}' at character ${t.pos}.${hint}`, t.pos);
    }

    // A function name with no argument list reads as a call with none.
    if (!this.isOp('(')) throw argumentCountError(fn, t.pos);
    this.advance();

    const args: Node[] = [];
    if (!this.isOp(')')) {
      for (;;) {
        args.push(this.parseExpr(0));
        if (!this.isOp(',')) break;
        this.advance();
      }
    }
    this.expectClose();

    if (args.length !== fn.arity) throw argumentCountError(fn, t.pos);

    if (fn.lengthArg !== null) {
      const arg = args[fn.lengthArg];
      const ok =
        arg.kind === 'num' && Number.isInteger(arg.value) && arg.value >= 1 && arg.value <= MAX_LENGTH_ARG;
      if (!ok) throw new FormulaError(LENGTH_MESSAGE, arg.pos);
    }

    return { kind: 'call', name: fn.name, args, pos: t.pos };
  }
}

/** Parses source text (or its tokens) into a syntax tree. Throws `FormulaError`. */
export function parse(input: string | Token[], country: Country = COUNTRIES.in): Node {
  const tokens = typeof input === 'string' ? tokenize(input) : input;
  return new Parser(tokens, country).parseFormula();
}
