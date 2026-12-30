import type { OverlayCreateFiguresCallbackParams, OverlayFigure, OverlayTemplate } from 'klinecharts';
import { describe, expect, it } from 'vitest';
import { measureOverlay } from './measure';
import { rectOverlay } from './rect';
import { textNoteOverlay } from './textNote';

const DAY = 86_400_000;
const START = Date.UTC(2026, 5, 1);

/** Ten daily bars, and the pieces of the library's figure callback the overlays read. */
function params(over: {
  points: Array<{ timestamp?: number; value?: number }>;
  coordinates: Array<{ x: number; y: number }>;
  extendData?: unknown;
  period?: { type: string; span: number };
  width?: number;
  precision?: number;
  countryId?: string;
}): OverlayCreateFiguresCallbackParams<unknown> {
  const bars = Array.from({ length: 10 }, (_, i) => ({ timestamp: START + i * DAY }));
  return {
    chart: { getDataList: () => bars, getPeriod: () => over.period ?? { type: 'day', span: 1 }, getSymbol: () => ({ ticker: 'T', pricePrecision: over.precision ?? 2, countryId: over.countryId }) },
    overlay: { points: over.points, extendData: over.extendData },
    coordinates: over.coordinates,
    bounding: { width: over.width ?? 800, height: 400 },
  } as unknown as OverlayCreateFiguresCallbackParams<unknown>;
}

function figures(template: OverlayTemplate, p: OverlayCreateFiguresCallbackParams<unknown>): OverlayFigure[] {
  const made = template.createPointFigures?.(p);
  return made === undefined ? [] : ([] as OverlayFigure[]).concat(made);
}

describe('the rectangle', () => {
  it('is drawn between its two corners, whichever is dragged to which', () => {
    const [box] = figures(rectOverlay, params({ points: [], coordinates: [{ x: 300, y: 100 }, { x: 100, y: 250 }] }));
    expect(box.type).toBe('rect');
    expect(box.attrs).toEqual({ x: 100, y: 100, width: 200, height: 150 });
  });

  it('is nothing until it has a second corner, and takes three steps (two clicks)', () => {
    expect(figures(rectOverlay, params({ points: [], coordinates: [{ x: 1, y: 1 }] }))).toEqual([]);
    expect(rectOverlay.totalStep).toBe(3);
  });
});

describe('the text note', () => {
  it('draws its words at its point, as a text figure', () => {
    const [text] = figures(textNoteOverlay, params({ points: [], coordinates: [{ x: 50, y: 60 }], extendData: '<b>Breakout</b>' }));
    expect(text).toMatchObject({ type: 'text', attrs: { x: 50, y: 60, text: '<b>Breakout</b>' } });
  });

  it('draws nothing while it has no words, or when what it holds is not text', () => {
    expect(figures(textNoteOverlay, params({ points: [], coordinates: [{ x: 1, y: 1 }], extendData: '' }))).toEqual([]);
    expect(figures(textNoteOverlay, params({ points: [], coordinates: [{ x: 1, y: 1 }], extendData: { html: '<b>x</b>' } }))).toEqual([]);
    expect(textNoteOverlay.totalStep).toBe(2);
  });
});

describe('the price range measure', () => {
  const from = { timestamp: START + DAY, value: 2941.1 };
  const to = { timestamp: START + 6 * DAY, value: 2988.35 };
  const box = [{ x: 100, y: 200 }, { x: 300, y: 120 }];

  it('draws the box and a label with the move in rupees, in percent and in sessions', () => {
    const made = figures(measureOverlay, params({ points: [from, to], coordinates: box }));
    expect(made.map((f) => f.type)).toEqual(['rect', 'text']);
    expect(made[0].attrs).toEqual({ x: 100, y: 120, width: 200, height: 80 });
    expect((made[1].attrs as { text: string }).text).toBe('Δ₹ +47.25 · Δ% +1.61% · 5 sessions');
  });

  it('reads a NAV to the 4 dp the chart is set to, and a price to 2', () => {
    const nav = [{ timestamp: START + DAY, value: 86.4312 }, { timestamp: START + 4 * DAY, value: 86.4744 }];
    const made = figures(measureOverlay, params({ points: nav, coordinates: box, precision: 4 }));
    expect((made[1].attrs as { text: string }).text).toBe('Δ₹ +0.0432 · Δ% +0.05% · 3 sessions');
    const price = figures(measureOverlay, params({ points: nav, coordinates: box, precision: 2 }));
    expect((price[1].attrs as { text: string }).text).toBe('Δ₹ +0.04 · Δ% +0.05% · 3 sessions');
  });

  it('draws dollars when the chart says it shows a US stock', () => {
    const made = figures(measureOverlay, params({ points: [from, to], coordinates: box, countryId: 'us' }));
    expect((made[1].attrs as { text: string }).text).toBe('Δ$ +47.25 · Δ% +1.61% · 5 sessions');
  });

  it('writes a fall with U+2212 and counts weeks in a weekly view', () => {
    const made = figures(measureOverlay, params({ points: [to, from], coordinates: box, period: { type: 'week', span: 1 } }));
    expect((made[1].attrs as { text: string }).text).toBe('Δ₹ −47.25 · Δ% −1.58% · 5 weeks');
  });

  it('sits above the box, and below it when the box is at the top of the plot', () => {
    const above = figures(measureOverlay, params({ points: [from, to], coordinates: box }))[1].attrs as { y: number; baseline: string };
    expect(above.baseline).toBe('bottom');
    expect(above.y).toBeLessThan(120);
    const top = [{ x: 100, y: 4 }, { x: 300, y: 60 }];
    const below = figures(measureOverlay, params({ points: [from, to], coordinates: top }))[1].attrs as { y: number; baseline: string };
    expect(below.baseline).toBe('top');
    expect(below.y).toBeGreaterThan(60);
  });

  it('stays inside the plot at its right edge', () => {
    const edge = [{ x: 700, y: 200 }, { x: 790, y: 120 }];
    const { x } = figures(measureOverlay, params({ points: [from, to], coordinates: edge, width: 800 }))[1].attrs as { x: number };
    expect(x).toBeLessThan(800 - 100);
  });

  it('says a dash for the bars when the chart has none to count by, not 0', () => {
    const empty = params({ points: [from, to], coordinates: box });
    (empty.chart as unknown as { getDataList: () => unknown[] }).getDataList = () => [];
    const text = (figures(measureOverlay, empty)[1].attrs as { text: string }).text;
    expect(text).toBe('\u0394\u20B9 +47.25 \u00B7 \u0394% +1.61% \u00B7 \u2014');
  });

  it('is only the box until it has both its points, and nothing until it has a second corner', () => {
    expect(figures(measureOverlay, params({ points: [from], coordinates: box })).map((f) => f.type)).toEqual(['rect']);
    expect(figures(measureOverlay, params({ points: [from], coordinates: [box[0]] }))).toEqual([]);
  });
});
