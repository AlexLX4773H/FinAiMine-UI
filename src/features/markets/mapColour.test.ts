import { describe, expect, it } from 'vitest';
import { MAP_RANGES, type MapRange } from '../../lib/prefs/schema';
import tokensCss from '../../styles/tokens.css?raw';
import {
  CLIP_PCT,
  formatMapChange,
  LEGEND_SWATCHES,
  NEUTRAL,
  PNL_STEPS,
  RANGE_STEPS,
  stepsForRange,
  tileChange,
  tileColour,
  tileColourForSteps,
  ytdScaleRange,
} from './mapColour';

function token(name: string): [number, number, number] {
  const hex = new RegExp(`--${name}:\\s*#([0-9a-f]{6})`, 'i').exec(tokensCss)?.[1];
  if (!hex) throw new Error(`token --${name} not found`);
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

const luminance = ([r, g, b]: number[]) => {
  const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** What `color-mix(in srgb, pole P%, var(--surface-2))` paints. */
const fill = (pole: string, percent: number) => {
  const a = token(pole);
  const b = token('surface-2');
  return a.map((v, i) => v * (percent / 100) + b[i] * (1 - percent / 100));
};

const TEXT = { bg: token('bg'), platinum: token('platinum') };

describe('tileColour', () => {
  it('says which way a coloured tile moved, so a texture can back the colour up', () => {
    expect(tileColour(-1.5).pole).toBe('down');
    expect(tileColour(1.5).pole).toBe('up');
    expect(tileColour(0.1).pole).toBeNull();
    expect(tileColour(null).pole).toBeNull();
  });

  it('is neutral at zero, inside the dead band, and for a missing change', () => {
    expect(tileColour(0)).toEqual(NEUTRAL);
    expect(tileColour(0.1)).toEqual(NEUTRAL);
    expect(tileColour(-0.1)).toEqual(NEUTRAL);
    expect(tileColour(null)).toEqual(NEUTRAL);
    expect(tileColour(Number.NaN)).toEqual(NEUTRAL);
  });

  it('uses the down pole below zero and the up pole above it', () => {
    expect(tileColour(1.5).background).toContain('var(--up)');
    expect(tileColour(-1.5).background).toContain('var(--down)');
  });

  it('gets stronger with the size of the move and clips at 3%', () => {
    const steps = [0.5, 1.5, 2.5, 3].map((v) => tileColour(v).step);
    expect(steps).toEqual([1, 2, 3, 4]);
    expect(tileColour(7.9)).toEqual(tileColour(CLIP_PCT));
    expect(tileColour(-7.9)).toEqual(tileColour(-CLIP_PCT));
    expect(tileColour(-2.5).step).toBe(3);
  });

  it('gives the same step on both sides of zero', () => {
    for (const v of [0.3, 0.9, 1.9, 2.9, 3]) expect(tileColour(-v).step).toBe(tileColour(v).step);
  });
});

describe('map colour scale: every label is readable on its tile', () => {
  const steps = LEGEND_SWATCHES.filter((s) => s.step > 0);
  it('has a swatch for every step on each side, in order, with a neutral middle', () => {
    expect(LEGEND_SWATCHES.map((s) => s.step)).toEqual([4, 3, 2, 1, 0, 1, 2, 3, 4]);
    expect(LEGEND_SWATCHES.map((s) => s.pole)).toEqual(['down', 'down', 'down', 'down', null, 'up', 'up', 'up', 'up']);
  });

  it.each(steps)('the label on the $pole step $step has at least 4.5:1 contrast', ({ pole, percent, text }) => {
    expect(pole).not.toBeNull();
    expect(contrast(TEXT[text], fill(pole as string, percent))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(steps.filter((s) => s.pole === 'down'))(
    'the label on the falling step $step is still 4.5:1 on the lines of its hatch (the lines go the way that helps the label)',
    ({ percent, text }) => {
      const base = fill('down', percent);
      // tokens.css: --hatch-dark lays --bg at 40%, --hatch lays --platinum at 28%.
      const [toward, share] = text === 'platinum' ? [TEXT.bg, 0.4] : [TEXT.platinum, 0.28];
      const line = base.map((v, i) => v * (1 - share) + toward[i] * share);
      expect(contrast(TEXT[text], line)).toBeGreaterThanOrEqual(4.5);
      expect(tokensCss).toContain(text === 'platinum' ? '--hatch-dark:' : '--hatch:');
    },
  );

  it('the neutral tile keeps platinum text at 4.5:1 or better', () => {
    expect(contrast(TEXT.platinum, token('surface-2'))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['up', 'down'])('the %s steps get visibly stronger from one step to the next', (pole) => {
    const arm = steps.filter((s) => s.pole === pole);
    let previous: number[] = token('surface-2');
    for (const s of arm.sort((a, b) => a.step - b.step)) {
      const f = fill(pole, s.percent);
      expect(contrast(previous, f)).toBeGreaterThanOrEqual(1.15);
      previous = f;
    }
  });

  it('writes the percentage the legend and the tile paint from the same numbers', () => {
    const strong = steps.find((s) => s.pole === 'up' && s.step === 4);
    expect(tileColour(3).background).toBe(`color-mix(in srgb, var(--up) ${strong?.percent}%, var(--surface-2))`);
  });

  it('uses the configured inclusive thresholds for every range and preserves contrast', () => {
    const expected: Record<Exclude<MapRange, 'YTD'>, readonly [number, number, number, number]> = {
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
    expect(RANGE_STEPS).toEqual(expected);

    for (const range of MAP_RANGES) {
      const thresholds = stepsForRange(range, '2026-12-09');
      expect(tileColour(thresholds[0] - 0.001, range, '2026-12-09').step).toBe(0);
      thresholds.forEach((boundary, idx) => {
        const up = tileColour(boundary, range, '2026-12-09');
        const down = tileColour(-boundary, range, '2026-12-09');
        expect(up.step).toBe(idx + 1);
        expect(down.step).toBe(idx + 1);
        const upSwatch = LEGEND_SWATCHES.find((s) => s.pole === 'up' && s.step === idx + 1)!;
        const downSwatch = LEGEND_SWATCHES.find((s) => s.pole === 'down' && s.step === idx + 1)!;
        expect(contrast(TEXT[up.text], fill('up', upSwatch.percent))).toBeGreaterThanOrEqual(4.5);
        expect(contrast(TEXT[down.text], fill('down', downSwatch.percent))).toBeGreaterThanOrEqual(4.5);
      });
    }
  });

  it('picks the YTD threshold row nearest to elapsed calendar time since 1 January', () => {
    expect(ytdScaleRange('2026-01-05')).toBe('1W');
    expect(ytdScaleRange('2026-01-16')).toBe('2W');
    expect(ytdScaleRange('2026-02-01')).toBe('1M');
    expect(ytdScaleRange('2026-03-01')).toBe('2M');
    expect(ytdScaleRange('2026-04-05')).toBe('3M');
    expect(ytdScaleRange('2026-07-01')).toBe('6M');
    expect(ytdScaleRange('2026-12-09')).toBe('1Y');
  });

  it('formats large changes with fewer decimals and preserves null vs 0', () => {
    expect(formatMapChange(null)).toBe('\u2014');
    expect(formatMapChange(0)).toBe('0.00%');
    expect(formatMapChange(1.234)).toBe('+1.23%');
    expect(formatMapChange(-12.34)).toBe('\u221212.3%');
    expect(formatMapChange(1234.56)).toBe('+1,235%');
    expect(formatMapChange(1234)).toBe('+1,234%');
  });

  it('never falls back from an explicit null in returns_pct, while supporting older servers', () => {
    expect(tileChange({ returns_pct: { '1D': null } }, 2.5, '1D')).toEqual({ value: null, explicitNull: true });
    expect(tileChange({ returns_pct: { '1D': 0 } }, 2.5, '1D')).toEqual({ value: 0, explicitNull: false });
    expect(tileChange({ returns_pct: { '1Y': null } }, 2.5, '1Y')).toEqual({ value: null, explicitNull: true });
    expect(tileChange({}, 2.5, '1D')).toEqual({ value: 2.5, explicitNull: false });
    expect(tileChange({}, 2.5, '1Y')).toEqual({ value: null, explicitNull: false });
  });

  it('colours PNL_STEPS at exact and just-below boundaries, keeping null, zero and nonfinite neutral', () => {
    expect(PNL_STEPS).toEqual([2, 10, 25, 50]);
    for (const bad of [null, undefined, 0, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(tileColourForSteps(bad, PNL_STEPS)).toEqual(NEUTRAL);
    }
    PNL_STEPS.forEach((boundary, idx) => {
      const belowUp = tileColourForSteps(boundary - 0.01, PNL_STEPS);
      const belowDown = tileColourForSteps(-(boundary - 0.01), PNL_STEPS);
      expect(belowUp.step).toBe(idx);
      expect(belowDown.step).toBe(idx);
      expect(tileColourForSteps(boundary, PNL_STEPS).step).toBe(idx + 1);
      expect(tileColourForSteps(-boundary, PNL_STEPS).step).toBe(idx + 1);
      expect(tileColourForSteps(boundary, PNL_STEPS).pole).toBe('up');
      expect(tileColourForSteps(-boundary, PNL_STEPS).pole).toBe('down');
    });
    expect(tileColourForSteps(180, PNL_STEPS)).toEqual(tileColourForSteps(50, PNL_STEPS));
    expect(tileColourForSteps(-180, PNL_STEPS)).toEqual(tileColourForSteps(-50, PNL_STEPS));
  });
});
