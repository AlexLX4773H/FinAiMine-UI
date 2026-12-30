// The chart's look, built from the design tokens. A canvas cannot resolve `var(--x)`, so each colour is read from
// the page's computed style when the chart is made. Nothing here is a literal colour: the tokens are the palette.
import type { DeepPartial, KLineData, NeighborData, Nullable, Styles } from 'klinecharts';
import { COUNTRIES, type Country } from '../../app/country/country';
import { shortDate } from '../../lib/format';
import { moneyFor } from '../../lib/money';

export interface ChartColors {
  up: string;
  down: string;
  flat: string;
  gold: string;
  border: string;
  borderControl: string;
  platinum: string;
  silver: string;
  silverDim: string;
  surface: string;
  surface2: string;
  /** The user-series palette, in order. */
  series: string[];
  font: string;
}

const SERIES_TOKENS = ['--series-1', '--series-2', '--series-3', '--series-4'] as const;
const LABEL_SIZE = 11;
/** The opacity of a histogram or a volume bar. */
export const BAR_ALPHA = 0.6;
/** Candles for a bar that has no figures: nothing is drawn, so the slot reads as a gap. */
const INVISIBLE = 'transparent';

function token(style: CSSStyleDeclaration, name: string): string {
  const value = style.getPropertyValue(name).trim();
  // A missing token would paint the chart in whatever the canvas defaults to, so fail where the cause is visible.
  if (value === '') throw new Error(`Design token ${name} is not defined`);
  return value;
}

/** The user-series palette, in the order it is handed out. */
export function seriesPalette(root: Element = document.documentElement): string[] {
  const s = getComputedStyle(root);
  return SERIES_TOKENS.map((name) => token(s, name));
}

/** One slot of the palette, or `null` where the page does not define it (the caller keeps what it has rather than failing). */
export function seriesSlot(slot: number, root: Element = document.documentElement): string | null {
  const value = getComputedStyle(root).getPropertyValue(SERIES_TOKENS[slot]).trim();
  return value === '' ? null : value;
}

/** A token colour at a given opacity, for canvas fills that should sit back (volume, histograms). */
export function withAlpha(colour: string, alpha: number): string {
  return `color-mix(in srgb, ${colour} ${Math.round(alpha * 100)}%, transparent)`;
}

/** Every chart colour, resolved from the tokens on `root`. */
export function chartColors(root: Element = document.documentElement): ChartColors {
  const s = getComputedStyle(root);
  return {
    up: token(s, '--up'),
    down: token(s, '--down'),
    flat: token(s, '--silver-dim'),
    gold: token(s, '--gold'),
    border: token(s, '--border'),
    borderControl: token(s, '--border-control'),
    platinum: token(s, '--platinum'),
    silver: token(s, '--silver'),
    silverDim: token(s, '--silver-dim'),
    surface: token(s, '--surface'),
    surface2: token(s, '--surface-2'),
    series: seriesPalette(root),
    font: token(s, '--font-sans'),
  };
}

/** `₹1,285.13 · 9 Dec` (or `$1,285.13 · 9 Dec` in US): the last close with the session it belongs to. */
export function lastPriceLabel(price: number | null, date: string, country: Country = COUNTRIES.in): string {
  return `${moneyFor(country).price(price)} · ${shortDate(date)}`;
}

type BarColors = { color: string; borderColor: string; wickColor: string };

function solid(colour: string): BarColors {
  return { color: colour, borderColor: colour, wickColor: colour };
}

/**
 * Up candles are hollow with an up outline; down candles are filled. The outline/fill choice is the library's
 * (`candle_up_stroke`: close above open is hollow), so the colour follows the same test and the two always agree.
 * A bar flagged `gap` has no figures to show and is drawn in nothing.
 */
export function candleColors(colors: ChartColors) {
  return (data: NeighborData<Nullable<KLineData>>): BarColors => {
    const bar = data.current;
    if (bar === null || bar.gap === true) return solid(INVISIBLE);
    if (bar.close > bar.open) return solid(colors.up);
    if (bar.close < bar.open) return solid(colors.down);
    return solid(colors.flat);
  };
}

/** Candles drawn in nothing, for the line and area types that draw the close themselves. */
export function hiddenCandle(): BarColors {
  return solid(INVISIBLE);
}

function textBox(colors: ChartColors) {
  return {
    color: colors.platinum,
    size: LABEL_SIZE,
    family: colors.font,
    weight: 400,
    borderSize: 1,
    borderColor: colors.borderControl,
    borderRadius: 4,
    paddingLeft: 4,
    paddingRight: 4,
    paddingTop: 2,
    paddingBottom: 2,
  };
}

function axis(colors: ChartColors) {
  return {
    axisLine: { show: true, color: colors.border, size: 1 },
    tickLine: { show: true, color: colors.border, size: 1, length: 3 },
    tickText: { show: true, color: colors.silverDim, size: LABEL_SIZE, weight: 400, family: colors.font },
  };
}

/** The KLineChart styles for this app, from the page's tokens. */
export function chartStyles(root: Element = document.documentElement): DeepPartial<Styles> {
  const colors = chartColors(root);
  const box = textBox(colors);
  return {
    grid: {
      show: true,
      horizontal: { show: true, size: 1, color: colors.border, style: 'solid' },
      vertical: { show: false },
    },
    candle: {
      type: 'candle_up_stroke',
      bar: candleColors(colors),
      area: { point: { show: false, animation: false } },
      priceMark: {
        show: true,
        high: { show: false },
        low: { show: false },
        last: {
          show: true,
          line: { show: true, style: 'dashed', dashedValue: [4, 4], size: 1, color: colors.silverDim },
          text: { show: true, ...box, backgroundColor: colors.surface2 },
          extendTexts: [
            { show: true, ...box, position: 'below_price', backgroundColor: colors.surface2, updateInterval: 0 },
          ],
        },
      },
      // The readout is the workspace's own legend, which shows a missing figure as a dash.
      tooltip: { showRule: 'none' },
    },
    indicator: {
      lines: colors.series.map((color) => ({ color, size: 1, style: 'solid', smooth: false, dashedValue: [2, 2] })),
      // A histogram (the built-in MACD) sits behind the lines: up and down at 60%, not the loud candle colours.
      bars: [
        {
          style: 'fill',
          borderStyle: 'solid',
          borderSize: 1,
          borderDashedValue: [2, 2],
          upColor: withAlpha(colors.up, BAR_ALPHA),
          downColor: withAlpha(colors.down, BAR_ALPHA),
          noChangeColor: withAlpha(colors.flat, BAR_ALPHA),
        },
      ],
      lastValueMark: { show: false },
      tooltip: { showRule: 'none' },
    },
    xAxis: { show: true, ...axis(colors) },
    yAxis: { show: true, ...axis(colors) },
    separator: { size: 1, color: colors.border, fill: true, activeBackgroundColor: colors.surface2 },
    crosshair: {
      show: true,
      horizontal: {
        show: true,
        line: { show: true, style: 'dashed', dashedValue: [4, 4], size: 1, color: colors.silver },
        text: { show: true, ...box, backgroundColor: colors.surface2 },
      },
      vertical: {
        show: true,
        line: { show: true, style: 'dashed', dashedValue: [4, 4], size: 1, color: colors.silver },
        text: { show: true, ...box, backgroundColor: colors.surface2 },
      },
    },
    // Drawings are platinum at 1px until selected, when their handles turn gold (design 9.2).
    overlay: {
      point: {
        color: colors.platinum,
        borderColor: colors.platinum,
        borderSize: 1,
        radius: 3,
        activeColor: colors.gold,
        activeBorderColor: colors.gold,
        activeBorderSize: 1,
        activeRadius: 4,
      },
      line: { color: colors.platinum, size: 1, style: 'solid', smooth: false, dashedValue: [4, 4] },
      // A rectangle and a measure are outlined in platinum over a faint fill of it.
      rect: {
        style: 'stroke_fill',
        color: withAlpha(colors.platinum, 0.08),
        borderColor: colors.platinum,
        borderSize: 1,
        borderStyle: 'solid',
        borderDashedValue: [4, 4],
        borderRadius: 0,
      },
      polygon: {
        style: 'stroke_fill',
        color: withAlpha(colors.platinum, 0.08),
        borderColor: colors.platinum,
        borderSize: 1,
        borderStyle: 'solid',
        borderDashedValue: [4, 4],
      },
      // The Fibonacci levels and any drawing's label.
      text: { ...box, style: 'fill', backgroundColor: colors.surface2 },
    },
  };
}
