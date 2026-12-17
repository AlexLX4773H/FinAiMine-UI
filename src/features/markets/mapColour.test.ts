import { describe, expect, it } from 'vitest';
import tokensCss from '../../styles/tokens.css?raw';
import { CLIP_PCT, LEGEND_SWATCHES, NEUTRAL, tileColour } from './mapColour';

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
});
