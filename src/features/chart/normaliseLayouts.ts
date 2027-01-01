// What was saved under `layouts` may be older than the code that reads it, hand-edited, or half written by a failed save:
// a layout with no pane heights, no named layouts at all, an indicator that is not an object. The chart assumes every field
// is there, so anything read from the saved state goes through here first and comes out whole. Nothing here throws, and
// a good value comes out equal to what went in.
import {
  DEFAULTS,
  RANGE_KEYS,
  type ChartLayout,
  type ChartType,
  type IndicatorConfig,
  type Interval,
  type LayoutsState,
} from '../../lib/prefs/schema';
import { normalizeName } from '../formula/editor';
import { FUND_LAYOUT, isFundLayoutKey } from './fundLayout';
import { catalogEntry, formulaName, isFormulaKind } from './indicators/catalog';
import { supersededSlot } from './supersededColours';
import { seriesSlot } from './theme';

// Each list is made from a record that must name every member of the schema's union and nothing else, so a member added
// to (or taken from) a union fails the compiler here until what is accepted is decided.
const TYPES = Object.keys({ candles: true, line: true, area: true } satisfies Record<ChartType, true>) as ChartType[];
const INTERVALS = Object.keys({ D: true, W: true, M: true } satisfies Record<Interval, true>) as Interval[];

const BUILT_IN = DEFAULTS.layouts.default;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((a) => a === value) ?? fallback;
}

const isNumbers = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((n) => typeof n === 'number' && Number.isFinite(n));

/** A saved colour, moved to the palette's current colour when it is one the palette used to have; any other colour as it was. */
function colour(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const slot = supersededSlot(raw);
  return slot === null ? raw : (seriesSlot(slot) ?? raw);
}

/** An indicator the chart can draw, or `null` when what was saved cannot be one (it is dropped, not guessed at). */
function indicator(raw: unknown): IndicatorConfig | null {
  if (!isRecord(raw)) return null;
  const { id, kind } = raw;
  if (typeof id !== 'string' || id === '' || typeof kind !== 'string') return null;
  const spec = catalogEntry(kind);
  const formula = isFormulaKind(kind);
  if (!spec && !formula) return null;
  const plot = isRecord(raw.formula) ? raw.formula : null;
  const expr = plot?.expr;
  // A formula that lost its expression cannot be drawn.
  if (formula && typeof expr !== 'string') return null;
  const config: IndicatorConfig = {
    id,
    kind,
    params: isNumbers(raw.params) ? raw.params : spec ? [...spec.defaults] : [],
    color: colour(raw.color),
    width: raw.width === 2 ? 2 : 1,
    visible: typeof raw.visible === 'boolean' ? raw.visible : true,
    pane: oneOf(raw.pane, ['price', 'own'], spec?.pane ?? 'own'),
  };
  if (formula && typeof expr === 'string') config.formula = { expr, style: oneOf(plot?.style, ['line', 'histogram'], 'line') };
  return config;
}

function paneHeights(raw: unknown): Record<string, number> {
  if (!isRecord(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([, h]) => typeof h === 'number' && Number.isFinite(h) && h > 0)) as Record<
    string,
    number
  >;
}

function repeatKey(config: IndicatorConfig): string {
  if (isFormulaKind(config.kind)) {
    return `formula:${normalizeName(formulaName(config.kind)).toLowerCase()}`;
  }
  return `${config.kind}:${JSON.stringify(config.params)}`;
}

/** One layout, whole: every field is its own where it is valid and the fallback's (the built-in default's, for a stock) where it is not. */
export function normaliseLayout(raw: unknown, fallback: ChartLayout = BUILT_IN): ChartLayout {
  if (!isRecord(raw)) return fallback;
  const taken = new Set<string>();
  const seen = new Set<string>();
  const indicators = Array.isArray(raw.indicators)
    ? raw.indicators.flatMap((item) => {
        const config = indicator(item);
        if (!config || taken.has(config.id)) return [];
        const key = repeatKey(config);
        if (seen.has(key)) return [];
        taken.add(config.id);
        seen.add(key);
        return [config];
      })
    : fallback.indicators;
  return {
    type: oneOf(raw.type, TYPES, fallback.type),
    range: oneOf(raw.range, RANGE_KEYS, fallback.range),
    interval: oneOf(raw.interval, INTERVALS, fallback.interval),
    indicators,
    compare: Array.isArray(raw.compare) ? raw.compare.filter((id): id is string => typeof id === 'string' && id.trim() !== '') : fallback.compare,
    paneHeights: paneHeights(raw.paneHeights),
  };
}

/**
 * A fund's layout, whole. It starts from the fund's own default (never the stock's), and what a NAV cannot have is taken
 * away: it is always an area at a daily bar size, never an intraday range (1D/2D), and the only indicators it can hold are
 * formulas (a fund has no delivery, volume or sentiment, and its toolbar has no indicator menu).
 */
export function normaliseFundLayout(raw: unknown): ChartLayout {
  const whole = normaliseLayout(raw, FUND_LAYOUT);
  const range = whole.range === '1D' || whole.range === '2D' ? FUND_LAYOUT.range : whole.range;
  return { ...whole, range, type: 'area', interval: 'D', indicators: whole.indicators.filter((i) => isFormulaKind(i.kind)) };
}

/** The saved layouts, whole: a default, a record of stocks' own, and a list of named layouts with unique names. */
export function normaliseLayouts(raw: unknown, fallback: ChartLayout = BUILT_IN): LayoutsState {
  const source = isRecord(raw) ? raw : {};
  const perSymbol: LayoutsState['perSymbol'] = {};
  if (isRecord(source.perSymbol)) {
    for (const [symbol, layout] of Object.entries(source.perSymbol)) {
      if (isRecord(layout)) perSymbol[symbol] = isFundLayoutKey(symbol) ? normaliseFundLayout(layout) : normaliseLayout(layout, fallback);
    }
  }
  const named: LayoutsState['named'] = [];
  if (Array.isArray(source.named)) {
    for (const item of source.named) {
      if (!isRecord(item) || typeof item.name !== 'string' || !isRecord(item.layout)) continue;
      const name = item.name.trim();
      if (name === '' || named.some((n) => n.name.toLowerCase() === name.toLowerCase())) continue;
      named.push({ name, layout: normaliseLayout(item.layout, fallback) });
    }
  }
  return { default: isRecord(source.default) ? normaliseLayout(source.default, fallback) : fallback, perSymbol, named };
}
