// The editor's own small logic, kept out of the component so it can be tested without a screen: how a formula is
// coloured, what the box offers while you type, where the error's caret goes and what counts as the same name.
import { COUNTRIES, type Country } from '../../app/country/country';
import type { SavedFormula } from '../../lib/prefs/schema';
import { FUNCTIONS, SERIES_ALIASES, SERIES_NAMES, type SeriesName } from './functions';

export type PartKind = 'number' | 'field' | 'function' | 'name' | 'op' | 'punct' | 'space' | 'other';

export interface Part {
  text: string;
  kind: PartKind;
}

// One alternative for each kind of part, and a last one that takes any single character, so nothing is ever dropped.
const PARTS = /(\s+)|(\d+(?:\.\d+)?|\.\d+)|([A-Za-z_][A-Za-z0-9_]*)|(>=|<=|==|!=|[+\-*/^<>−])|([(),])|([\s\S])/gu;

const FIELDS: ReadonlySet<string> = new Set([...SERIES_NAMES, ...Object.keys(SERIES_ALIASES)]);
const FUNCTION_NAMES: ReadonlySet<string> = new Set(FUNCTIONS.map((f) => f.name));

/**
 * A formula cut into coloured parts. It is lenient where the tokenizer is strict (it never throws, and keeps the white
 * space), because it paints half-typed text; what is wrong is the parser's to say. The parts always join back to `src`.
 */
export function highlight(src: string): Part[] {
  const parts: Part[] = [];
  for (const m of src.matchAll(PARTS)) {
    const [text, space, number, ident, op, punct] = m;
    let kind: PartKind = 'other';
    if (space !== undefined) kind = 'space';
    else if (number !== undefined) kind = 'number';
    else if (ident !== undefined) kind = FIELDS.has(ident) ? 'field' : FUNCTION_NAMES.has(ident) ? 'function' : 'name';
    else if (op !== undefined) kind = 'op';
    else if (punct !== undefined) kind = 'punct';
    parts.push({ text, kind });
  }
  return parts;
}

const FIELD_HINTS: Record<SeriesName, string> = {
  open: "Session's open",
  high: "Session's high",
  low: "Session's low",
  close: "Session's close",
  volume: 'Shares traded',
  delivery_pct: 'Share of traded shares that were delivered, in %',
  nifty: 'Nifty 50 close on the same date',
};

export interface Suggestion {
  name: string;
  kind: 'field' | 'function';
  /** The signature of a function, a few words for a field. */
  detail: string;
}

const ALL: readonly Suggestion[] = [
  ...SERIES_NAMES.map((name): Suggestion => ({ name, kind: 'field', detail: FIELD_HINTS[name] })),
  ...FUNCTIONS.map((f): Suggestion => ({ name: f.name, kind: 'function', detail: f.signature })),
];

function suggestionsFor(country: Country): readonly Suggestion[] {
  if (country.id === 'in') return ALL;
  const fields: Suggestion[] = SERIES_NAMES.filter(
    (name) => (country.hasDelivery || name !== 'delivery_pct') && (country.indexField === 'nifty' || name !== 'nifty'),
  ).map((name) => ({ name, kind: 'field', detail: FIELD_HINTS[name] }));
  if (country.indexField === 'index') {
    fields.push({ name: 'index', kind: 'field', detail: `${country.indexName} close on the same date` });
  }
  return [
    ...fields,
    ...FUNCTIONS.map((f): Suggestion => ({ name: f.name, kind: 'function', detail: f.signature })),
  ];
}

const isIdent = (c: string | undefined) => c !== undefined && /[A-Za-z0-9_]/.test(c);

export interface SuggestionsAt {
  /** The word being typed: from here to `end`, which is replaced when one is chosen. */
  start: number;
  end: number;
  items: Suggestion[];
}

/**
 * What to offer for the word the caret is in: the fields and then the functions that begin with what is typed before
 * the caret, whatever the case. Nothing after an operator or inside a number, nor for a word that is already whole and
 * has nothing else it could be.
 */
export function suggestionsAt(src: string, caret: number, country: Country = COUNTRIES.in): SuggestionsAt {
  let start = caret;
  while (start > 0 && isIdent(src[start - 1])) start -= 1;
  let end = caret;
  while (isIdent(src[end])) end += 1;
  const none = { start, end, items: [] };
  const typed = src.slice(start, caret);
  if (typed === '' || /^\d/.test(typed)) return none;
  const lower = typed.toLowerCase();
  const items = suggestionsFor(country).filter((s) => s.name.startsWith(lower));
  if (items.length === 1 && items[0].name === lower && src.slice(start, end).toLowerCase() === lower) return none;
  return { start, end, items };
}

/** The text and caret once a suggestion replaces the word: a function gets its opening bracket, unless one is there. */
export function applySuggestion(
  src: string,
  range: Pick<SuggestionsAt, 'start' | 'end'>,
  suggestion: Suggestion,
): { text: string; caret: number } {
  const head = src.slice(0, range.start);
  const tail = src.slice(range.end);
  if (suggestion.kind === 'function') {
    if (tail.startsWith('(')) return { text: `${head}${suggestion.name}${tail}`, caret: head.length + suggestion.name.length + 1 };
    return { text: `${head}${suggestion.name}(${tail}`, caret: head.length + suggestion.name.length + 1 };
  }
  return { text: `${head}${suggestion.name}${tail}`, caret: head.length + suggestion.name.length };
}

/** How much of a formula the error shows around its caret. */
const SNIPPET_WIDTH = 48;
const SNIPPET_BEFORE = 24;
const ELLIPSIS = '…';

/**
 * The part of the formula to show under the input, and where the caret goes in it (a count of characters from its start).
 * `pos` is the error's 1-based character, as the engine gives it: one past the end is an unfinished formula. A line break
 * is shown as a space so each character keeps its place.
 */
export function errorSnippet(src: string, pos: number): { text: string; offset: number } {
  const flat = src.replace(/\s/g, ' ');
  const index = Math.min(Math.max(pos - 1, 0), flat.length);
  const start = Math.max(0, index - SNIPPET_BEFORE);
  const end = Math.min(flat.length, start + SNIPPET_WIDTH);
  const head = start > 0 ? ELLIPSIS : '';
  const tail = end < flat.length ? ELLIPSIS : '';
  return { text: `${head}${flat.slice(start, end)}${tail}`, offset: index - start + head.length };
}

/** A name as it is kept: no space at either end, and one space wherever there were several. */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** The longest a name made from an expression is: the full expression stays in the formula, the label is only what the legend says. */
export const MAX_LABEL_LENGTH = 40;

/** What a formula is called on the chart: its name, or when it has none, the expression cut to a length a legend can hold. */
export function formulaLabel(name: string, expr: string): string {
  const named = normalizeName(name);
  if (named !== '') return named;
  const flat = normalizeName(expr);
  return flat.length <= MAX_LABEL_LENGTH ? flat : `${flat.slice(0, MAX_LABEL_LENGTH - 1).trimEnd()}…`;
}

const sameName = (a: string, b: string) => normalizeName(a).toLowerCase() === normalizeName(b).toLowerCase();

/** The saved formula that already has this name: case and the spaces in it do not make a different one. */
export function duplicateOf(saved: readonly SavedFormula[], name: string): SavedFormula | undefined {
  return saved.find((f) => sameName(f.name, name));
}
