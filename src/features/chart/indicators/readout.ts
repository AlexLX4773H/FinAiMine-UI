// What an indicator's figures say at a bar, as text. The legend shows it and the keyboard announcement speaks it, so
// both read the same words from here.
import { COUNTRIES, type Country } from '../../../app/country/country';
import { fullDate, num, signed } from '../../../lib/format';
import { moneyFor } from '../../../lib/money';
import type { IndicatorConfig } from '../../../lib/prefs/schema';
import type { IndicatorReadouts, IndicatorValue } from '../engine';
import { toIso } from '../../../lib/isoDate';
import { FORMULA_PREVIEW_ID, indicatorTitle, isFormulaKind, specFor, type CatalogEntry } from './catalog';

const KEY_OF_SPIKE = 'spike';

/** Indicator kinds that only exist for markets with delivery data. */
export const DELIVERY_INDICATOR_KINDS: ReadonlySet<string> = new Set(['delivery_pct', 'delivery_spikes']);

/** Indicator kinds whose data comes from `/api/stocks/{symbol}/scores`. */
export const SCORE_INDICATOR_KINDS: ReadonlySet<string> = new Set(['piotroski', 'magic_formula']);

const HIDDEN_EXTRAS: ReadonlySet<string> = new Set([
  'cross',
  'lastCross',
  'lastCrossTimestamp',
  'periodEnd',
  'rank',
  'ranked',
  'earningsYield',
  'returnOnCapital',
]);

function monthYearFromTimestamp(ts: number): string {
  const parts = fullDate(toIso(ts)).split(' ');
  return parts.length === 3 ? `${parts[1]} ${parts[2]}` : fullDate(toIso(ts));
}

function readoutValue(values: readonly IndicatorValue[], key: string): number | null {
  return values.find((v) => v.key === key)?.value ?? null;
}

/** Latest Golden/Death cross label up to the current bar: e.g. `Golden cross 12 Nov 2026`. */
export function goldenCrossLine(values: readonly IndicatorValue[]): string | null {
  const kind = readoutValue(values, 'lastCross');
  const ts = readoutValue(values, 'lastCrossTimestamp');
  if ((kind !== 1 && kind !== -1) || ts === null) return null;
  return `${kind === 1 ? 'Golden cross' : 'Death cross'} ${fullDate(toIso(ts))}`;
}

/** Piotroski F-score summary in two parts: `7 of 9`, and the year it is for, which a narrow legend leaves out. */
export function piotroskiParts(values: readonly IndicatorValue[]): { score: string; year: string } | null {
  const score = readoutValue(values, 'score');
  const periodEnd = readoutValue(values, 'periodEnd');
  if (score === null || periodEnd === null) return null;
  return { score: `${score} of 9`, year: `year to ${monthYearFromTimestamp(periodEnd)}` };
}

/** The whole summary: e.g. `7 of 9 · year to Mar 2026`. */
export function piotroskiLine(values: readonly IndicatorValue[]): string | null {
  const parts = piotroskiParts(values);
  return parts === null ? null : `${parts.score} · ${parts.year}`;
}

/** Magic Formula summary in two parts: `rank 12 of 48`, and the figures behind it, which a narrow legend leaves out. */
export function magicFormulaParts(values: readonly IndicatorValue[], country: Country = COUNTRIES.in): { rank: string; figures: string } | null {
  const rank = readoutValue(values, 'rank');
  const ranked = readoutValue(values, 'ranked');
  const ey = readoutValue(values, 'earningsYield');
  const roc = readoutValue(values, 'returnOnCapital');
  if (rank === null || ranked === null || ey === null || roc === null) return null;
  return {
    rank: `rank ${rank} of ${ranked}`,
    figures: `earnings yield ${num(ey, 1, country.locale)}% · return on capital ${num(roc, 1, country.locale)}%`,
  };
}

/** The whole summary: e.g. `rank 12 of 48 · earnings yield 6.1% · return on capital 34.0%`. */
export function magicFormulaLine(values: readonly IndicatorValue[], country: Country = COUNTRIES.in): string | null {
  const parts = magicFormulaParts(values, country);
  return parts === null ? null : `${parts.rank} · ${parts.figures}`;
}

/** Display label for an indicator in the given country. */
export function indicatorDisplayLabel(entry: Pick<CatalogEntry, 'kind' | 'label'>, country: Country = COUNTRIES.in): string {
  return entry.kind === 'vs_nifty' ? `vs ${country.indexShort}` : entry.label;
}

/** The tooltip for a delivery spike, in the words the design gives. */
export function spikeText(delivery: number, average: number | null): string {
  return average === null ? `Delivery ${num(delivery, 1)}%` : `Delivery ${num(delivery, 1)}% vs 20-day average ${num(average, 1)}%`;
}

/** One figure, in the unit it is measured in. */
function formatFigure(kind: string, key: string, value: number, country: Country): string {
  const money = moneyFor(country);
  // A formula is in whatever unit its writer made: a ratio of 0.0123 must not read 0.01, nor a price 12.3456.
  if (isFormulaKind(kind)) return money.num(value, Math.abs(value) < 1 ? 4 : 2);
  switch (kind) {
    case 'volume':
    case 'obv':
      return money.shares(value);
    case 'delivery_pct':
      return `${num(value, 1)}%`;
    case 'news_sentiment':
      return key === 'count' ? `${money.num(value, 0)} ${value === 1 ? 'article' : 'articles'}` : signed(value, 2, country.locale);
    case 'vs_nifty':
      return money.num(value, 1);
    default:
      return money.num(value, 2);
  }
}

export interface FigureReadout {
  key: string;
  /** How the library draws it: only a `line` has a colour to tie it to. */
  type: string;
  /** A short name for it, where a number beside another is not self-evident (`DIF`, `Upper`, `20-day avg`). */
  label: string | null;
  /** The figure as text, or `null` for no value. */
  text: string | null;
  /** The number of sessions it still waits for, when it has too few to have a value. */
  needs: number | null;
}

/** The figures of an indicator to show, with their labels. A spike marker has none: it is said by `spikeLine`. */
export function figureReadouts(
  config: IndicatorConfig,
  spec: CatalogEntry,
  values: readonly IndicatorValue[],
  bars: number,
  country: Country = COUNTRIES.in,
): FigureReadout[] {
  if (config.kind === 'delivery_spikes') return [];
  if (config.kind === 'piotroski') {
    const score = readoutValue(values, 'score');
    return [{ key: 'score', type: 'line', label: null, text: score === null ? null : `${score} of 9`, needs: null }];
  }
  if (config.kind === 'magic_formula') {
    const rank = readoutValue(values, 'rank');
    const ranked = readoutValue(values, 'ranked');
    return [{ key: 'percentile', type: 'line', label: null, text: rank === null || ranked === null ? null : `${rank} of ${ranked}`, needs: null }];
  }
  const shown = values.filter((v) => !HIDDEN_EXTRAS.has(v.key) && (v.type !== 'extra' || config.kind === 'news_sentiment'));
  const several = shown.filter((v) => v.type !== 'extra').length > 1;
  return shown.map((v) => {
    const needs = spec.figureWarmup[v.key]?.(config.params) ?? null;
    const waiting = needs !== null && bars < needs;
    const goldenLabel =
      config.kind === 'golden_cross'
        ? v.key === 'fast'
          ? `SMA ${config.params[0] ?? 50}`
          : v.key === 'slow'
            ? `SMA ${config.params[1] ?? 200}`
            : null
        : null;
    return {
      key: v.key,
      type: v.type,
      // The library's own names label the lines of a built-in that has several, so no figure is told apart by colour alone.
      label: goldenLabel ?? spec.figureLabels[v.key] ?? (spec.source === 'builtin' && several ? v.title : null),
      text: waiting || v.value === null ? null : formatFigure(config.kind, v.key, v.value, country),
      needs: waiting ? needs : null,
    };
  });
}

/** The words for a delivery spike on this session, or `null` when it has none. */
export function spikeLine(values: readonly IndicatorValue[]): string | null {
  const get = (key: string) => values.find((v) => v.key === key)?.value ?? null;
  const delivery = get('delivery');
  // A spike is on this session when it has a marker; the figures for its tooltip are only there then.
  if (get(KEY_OF_SPIKE) === null || delivery === null) return null;
  return spikeText(delivery, get('average'));
}

/** What a screen reader hears for the visible indicators at a bar: each one by name, then its figures. */
export function announceIndicators(
  configs: readonly IndicatorConfig[],
  readouts: IndicatorReadouts,
  bars: number,
  country: Country = COUNTRIES.in,
): string {
  const parts: string[] = [];
  configs.forEach((config) => {
    const spec = specFor(config);
    if (!spec || !config.visible) return;
    if (!country.hasDelivery && DELIVERY_INDICATOR_KINDS.has(config.kind)) return;
    const title = indicatorTitle(indicatorDisplayLabel(spec, country), config.params);
    const needs = spec.warmup(config.params);
    if (bars < needs) {
      parts.push(`${title} needs ${needs} sessions`);
      return;
    }
    const values = readouts[config.id] ?? [];
    if (config.kind === 'delivery_spikes') {
      const spike = spikeLine(values);
      if (spike !== null) parts.push(`${title}: ${spike}`);
      return;
    }
    if (config.kind === 'piotroski') {
      const text = piotroskiLine(values);
      parts.push(`${title} ${text ?? 'no value'}`);
      return;
    }
    if (config.kind === 'magic_formula') {
      const text = magicFormulaLine(values, country);
      parts.push(`${title} ${text ?? 'no value'}`);
      return;
    }
    const figures = figureReadouts(config, spec, values, bars, country).map((f) => {
      const said = f.text ?? (f.needs === null ? 'no value' : `needs ${f.needs} sessions`);
      return f.label === null ? said : `${f.label} ${said}`;
    });
    if (config.kind === 'golden_cross') {
      const cross = goldenCrossLine(values);
      if (cross !== null) figures.push(cross);
    }
    if (figures.length > 0) parts.push(`${title} ${figures.join(', ')}`);
  });
  return parts.join('. ');
}

/** Added indicators whose figure the table of bars already has as a column of its own (the bar's delivery %), or that have a marker and no figure. */
const ALREADY_COLUMNS: ReadonlySet<string> = new Set(['delivery_pct', 'delivery_spikes']);

/** One figure of one added indicator, as a cell of the table of bars. */
export interface IndicatorCell {
  /** Stable for the figure: the indicator's id, and the figure's key unless it has only the one. */
  id: string;
  /** The column's name: the legend's name for the indicator, then the figure's own where it has several (`MACD 12, 26, 9 DIF`). */
  label: string;
  /** The figure as the legend writes it, or `null` for no value. */
  text: string | null;
}

/** A column of the table of bars that is an indicator's figure. */
export type TableColumn = Pick<IndicatorCell, 'id' | 'label'>;

/** What a row of the table holds for the indicators, by column id; a column missing from it has no value. */
export type TableCells = Record<string, string | null>;

/**
 * The visible indicators' figures as cells, from the same readings and the same wording as the legend, so the table and
 * the legend can never disagree. The columns are the cells of the latest bar; a row's values are the cells of its own.
 */
export function indicatorCells(
  configs: readonly IndicatorConfig[],
  readouts: IndicatorReadouts,
  bars: number,
  country: Country = COUNTRIES.in,
): IndicatorCell[] {
  return configs.flatMap((config) => {
    const spec = specFor(config);
    if (!spec || !config.visible || config.id === FORMULA_PREVIEW_ID) return [];
    if (!country.hasDelivery && DELIVERY_INDICATOR_KINDS.has(config.kind)) return [];
    const title = indicatorTitle(indicatorDisplayLabel(spec, country), config.params);
    const values = readouts[config.id] ?? [];
    // The table's own Delivery % column is this figure, and a spike is a marker on that same figure: neither is a column of its own.
    if (ALREADY_COLUMNS.has(config.kind)) return [];
    return figureReadouts(config, spec, values, bars, country).map((f) => ({
      id: `${config.id}:${f.key}`,
      label: f.label === null ? title : `${title} ${f.label}`,
      text: f.text,
    }));
  });
}
