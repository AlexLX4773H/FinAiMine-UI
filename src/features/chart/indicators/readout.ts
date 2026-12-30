// What an indicator's figures say at a bar, as text. The legend shows it and the keyboard announcement speaks it, so
// both read the same words from here.
import { COUNTRIES, type Country } from '../../../app/country/country';
import { num, shares, signed } from '../../../lib/format';
import { moneyFor } from '../../../lib/money';
import type { IndicatorConfig } from '../../../lib/prefs/schema';
import type { IndicatorReadouts, IndicatorValue } from '../engine';
import { FORMULA_PREVIEW_ID, indicatorTitle, isFormulaKind, specFor, type CatalogEntry } from './catalog';

const KEY_OF_SPIKE = 'spike';

/** Indicator kinds that only exist for markets with delivery data. */
export const DELIVERY_INDICATOR_KINDS: ReadonlySet<string> = new Set(['delivery_pct', 'delivery_spikes']);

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
      return country.id === 'in' ? shares(value) : money.shares(value);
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
  const shown = values.filter((v) => v.type !== 'extra' || config.kind === 'news_sentiment');
  const several = shown.filter((v) => v.type !== 'extra').length > 1;
  return shown.map((v) => {
    const needs = spec.figureWarmup[v.key]?.(config.params) ?? null;
    const waiting = needs !== null && bars < needs;
    return {
      key: v.key,
      type: v.type,
      // The library's own names label the lines of a built-in that has several, so no figure is told apart by colour alone.
      label: spec.figureLabels[v.key] ?? (spec.source === 'builtin' && several ? v.title : null),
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
    const figures = figureReadouts(config, spec, values, bars, country).map((f) => {
      const said = f.text ?? (f.needs === null ? 'no value' : `needs ${f.needs} sessions`);
      return f.label === null ? said : `${f.label} ${said}`;
    });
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
