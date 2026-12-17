// The Nifty map's colour scale: `--down` to `--surface-2` to `--up` on the day's change, clipped at +/-3%.
//
// It is stepped, not continuous. A continuous fill passes through mid-tones where neither platinum nor near-black text
// reaches 4.5:1, so some tile in the middle of the scale would always carry an unreadable label. These steps sit on
// either side of that band, and `mapColour.test.ts` checks every step's label against the real token values.

export const CLIP_PCT = 3;

export type Pole = 'up' | 'down';
type LabelInk = 'bg' | 'platinum';

/** Absolute change (in %) at which each step begins. Below the first, the tile is neutral. */
export const STEP_FROM = [0.25, 1, 2, CLIP_PCT] as const;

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

/** The colour of a tile for a 1-day change in %. A missing change is neutral, as is a move too small to colour. */
export function tileColour(change: number | null | undefined): TileColour {
  if (change == null || !Number.isFinite(change)) return NEUTRAL;
  const size = Math.abs(change);
  let step = 0;
  for (let i = 0; i < STEP_FROM.length; i += 1) if (size >= STEP_FROM[i]) step = i + 1;
  if (step === 0) return NEUTRAL;
  return colourOf(change < 0 ? 'down' : 'up', step);
}

export interface Swatch extends TileColour {
  percent: number;
}

/** The legend, from -3% or worse to +3% or better. Painted from the same numbers as the tiles. */
export const LEGEND_SWATCHES: readonly Swatch[] = [
  ...[4, 3, 2, 1].map((step) => ({ ...colourOf('down', step), ...ARMS.down[step - 1] })),
  { ...NEUTRAL, percent: 0 },
  ...[1, 2, 3, 4].map((step) => ({ ...colourOf('up', step), ...ARMS.up[step - 1] })),
];
