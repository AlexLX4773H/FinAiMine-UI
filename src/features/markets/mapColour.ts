// The Nifty map's colour scale: `--down` to `--surface-2` to `--up` on the chosen range's change.
//
// It is stepped, not continuous. A continuous fill passes through mid-tones where neither platinum nor near-black text
// reaches 4.5:1, so some tile in the middle of the scale would always carry an unreadable label. These steps sit on
// either side of that band, and `mapColour.test.ts` checks every step's label against the real token values.

import { pct } from '../../lib/format';
import type { MapRange } from '../../lib/prefs/schema';

export type Pole = 'up' | 'down';
type LabelInk = 'bg' | 'platinum';

export type StepThresholds = readonly [number, number, number, number];

/** Absolute change (in %) at which each step begins, inclusive. Below the first, the tile is neutral. */
export const RANGE_STEPS: Record<Exclude<MapRange, 'YTD'>, StepThresholds> = {
  '1D': [0.25, 1, 2, 3],
  '2D': [0.35, 1.5, 3, 4.5],
  '1W': [0.5, 2, 4, 7],
  '2W': [0.75, 3, 6, 10],
  '1M': [1, 5, 10, 15],
  '2M': [1.5, 7, 14, 21],
  '3M': [2, 8, 16, 25],
  '6M': [3, 12, 24, 36],
  '1Y': [4, 16, 32, 50],
  '2Y': [6, 25, 50, 80],
  '3Y': [8, 35, 70, 110],
  '5Y': [10, 50, 100, 175],
  '10Y': [15, 75, 150, 300],
  All: [15, 75, 150, 300],
};

/** Plain-wording heading text for each map range. */
export const MAP_RANGE_LABELS: Record<MapRange, string> = {
  '1D': '1-day change',
  '2D': '2-day change',
  '1W': '1-week change',
  '2W': '2-week change',
  '1M': '1-month change',
  '2M': '2-month change',
  '3M': '3-month change',
  '6M': '6-month change',
  YTD: 'change this year',
  '1Y': '1-year change',
  '2Y': '2-year change',
  '3Y': '3-year change',
  '5Y': '5-year change',
  '10Y': '10-year change',
  All: 'change since the first price',
};

const YTD_CANDIDATES: ReadonlyArray<{ range: Exclude<MapRange, 'YTD'>; days: number }> = [
  { range: '1W', days: 7 },
  { range: '2W', days: 14 },
  { range: '1M', days: 30.44 },
  { range: '2M', days: 60.88 },
  { range: '3M', days: 91.31 },
  { range: '6M', days: 182.62 },
  { range: '1Y', days: 365.25 },
];

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The step row from 1W to 1Y nearest to the time elapsed since 1 January at `asOf`. */
export function ytdScaleRange(asOf: string | null | undefined): Exclude<MapRange, 'YTD'> {
  const match = asOf ? ISO_DATE.exec(asOf) : null;
  if (!match) return '6M';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const elapsed = (Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / DAY_MS;
  let best = YTD_CANDIDATES[0];
  let bestDiff = Math.abs(elapsed - best.days);
  for (let i = 1; i < YTD_CANDIDATES.length; i += 1) {
    const candidate = YTD_CANDIDATES[i];
    const diff = Math.abs(elapsed - candidate.days);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best.range;
}

/** Step thresholds for a range; YTD picks the row nearest to elapsed calendar time since 1 January. */
export function stepsForRange(range: MapRange, asOf?: string | null): StepThresholds {
  return range === 'YTD' ? RANGE_STEPS[ytdScaleRange(asOf)] : RANGE_STEPS[range];
}

export function clipPctFor(range: MapRange, asOf?: string | null): number {
  return stepsForRange(range, asOf)[3];
}

/** Default 1-day scale constants kept for direct callers. */
export const CLIP_PCT = RANGE_STEPS['1D'][3];
export const STEP_FROM: StepThresholds = RANGE_STEPS['1D'];

/** Personal profit-or-loss thresholds: wider than 1D so routine holdings swings stay readable. */
export const PNL_STEPS: StepThresholds = [2, 10, 25, 50];

/** Formats a map change so large moves like +1,234% still fit on a tile. */
export function formatMapChange(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '\u2014';
  const abs = Math.abs(value);
  if (abs >= 100) return pct(value, 0);
  if (abs >= 10) return pct(value, 1);
  return pct(value, 2);
}

/** Resolves a tile's change for `range`. Never falls back from an explicit null. */
export function tileChange(
  row: { returns_pct?: Partial<Record<MapRange, number | null>> },
  fallback1d: number | null,
  range: MapRange,
): { value: number | null; explicitNull: boolean } {
  if (row.returns_pct && Object.prototype.hasOwnProperty.call(row.returns_pct, range)) {
    const value = row.returns_pct[range];
    if (value == null || !Number.isFinite(value)) return { value: null, explicitNull: true };
    return { value, explicitNull: false };
  }
  if (range === '1D') return { value: fallback1d, explicitNull: false };
  return { value: null, explicitNull: false };
}

export function hasReturnsMap(rows: ReadonlyArray<{ returns_pct?: Partial<Record<MapRange, number | null>> }>): boolean {
  return rows.some((row) => row.returns_pct !== undefined && row.returns_pct !== null);
}

interface ArmStep {
  /** How much of the pole colour is mixed into `--surface-2`. */
  percent: number;
  text: LabelInk;
}

const ARMS: Record<Pole, readonly ArmStep[]> = {
  up: [
    { percent: 22, text: 'platinum' },
    { percent: 46, text: 'platinum' },
    { percent: 72, text: 'bg' },
    { percent: 100, text: 'bg' },
  ],
  down: [
    { percent: 20, text: 'platinum' },
    { percent: 42, text: 'platinum' },
    { percent: 64, text: 'platinum' },
    { percent: 100, text: 'bg' },
  ],
};

export interface TileColour {
  /** 0 for neutral, 1 to 4 for a move of growing size. */
  step: number;
  /** Which way the tile moved; null for neutral. The colour alone does not say it to everyone, so the map adds a texture to a falling tile. */
  pole: Pole | null;
  /** The ink the tile's label is set in; the texture on a falling tile is lighter or darker to keep that label legible. */
  text: LabelInk;
  background: string;
  color: string;
}

export const NEUTRAL: TileColour = { step: 0, pole: null, text: 'platinum', background: 'var(--surface-2)', color: 'var(--platinum)' };

const mixed = (pole: Pole, percent: number) => `color-mix(in srgb, var(--${pole}) ${percent}%, var(--surface-2))`;
const ink = (text: LabelInk) => `var(--${text === 'bg' ? 'bg' : 'platinum'})`;

function colourOf(pole: Pole, step: number): TileColour {
  const arm = ARMS[pole][step - 1];
  return { step, pole, text: arm.text, background: mixed(pole, arm.percent), color: ink(arm.text) };
}

/** The colour of a tile for a change in % against explicit inclusive thresholds. */
export function tileColourForSteps(change: number | null | undefined, steps: StepThresholds): TileColour {
  if (change == null || !Number.isFinite(change)) return NEUTRAL;
  const size = Math.abs(change);
  let step = 0;
  for (let i = 0; i < steps.length; i += 1) if (size >= steps[i]) step = i + 1;
  if (step === 0) return NEUTRAL;
  return colourOf(change < 0 ? 'down' : 'up', step);
}

/** The colour of a tile for a change in % over `range`. A missing change is neutral, as is a move below the first step. */
export function tileColour(change: number | null | undefined, range: MapRange = '1D', asOf?: string | null): TileColour {
  return tileColourForSteps(change, stepsForRange(range, asOf));
}

export interface Swatch extends TileColour {
  percent: number;
}

/** The legend, from the bottom step to the top step. Painted from the same numbers as the tiles. */
export const LEGEND_SWATCHES: readonly Swatch[] = [
  ...[4, 3, 2, 1].map((step) => ({ ...colourOf('down', step), ...ARMS.down[step - 1] })),
  { ...NEUTRAL, percent: 0 },
  ...[1, 2, 3, 4].map((step) => ({ ...colourOf('up', step), ...ARMS.up[step - 1] })),
];
