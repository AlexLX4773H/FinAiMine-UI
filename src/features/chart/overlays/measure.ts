import type { OverlayTemplate } from 'klinecharts';
import { COUNTRIES } from '../../../app/country/country';
import { measureReadout, nearestIndex, type BarUnit } from '../drawings';
import { MEASURE_OVERLAY } from './names';

/** What a bar is in the chart's period: a session in a daily view, a week in a weekly one. */
function unitOf(type: string | undefined): BarUnit {
  if (type === 'week') return 'week';
  if (type === 'month') return 'month';
  return 'session';
}

const CHIP_GAP = 8;
/** A rough width for the label, to keep it inside the plot: the library does not measure text for an overlay. */
const CHAR_WIDTH = 6.5;
const CHIP_PADDING = 16;

/** A price range measure: a box between two points, and a label with the move in money and percent and the bars it spans. */
export const measureOverlay: OverlayTemplate = {
  name: MEASURE_OVERLAY,
  totalStep: 3,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ chart, overlay, coordinates, bounding }) => {
    if (coordinates.length < 2) return [];
    const [a, b] = coordinates;
    const [from, to] = overlay.points;
    const box = {
      type: 'rect',
      attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) },
      styles: { style: 'stroke_fill' },
    };
    if (typeof from?.value !== 'number' || typeof to?.value !== 'number') return box;
    const bars = chart.getDataList();
    const first = typeof from.timestamp === 'number' ? nearestIndex(bars, from.timestamp) : -1;
    const last = typeof to.timestamp === 'number' ? nearestIndex(bars, to.timestamp) : -1;
    // The move reads to the precision the chart was set to: 4 dp on a fund's NAV, 2 dp on a stock's price.
    const symbol = chart.getSymbol();
    const read = measureReadout(
      { value: from.value },
      { value: to.value },
      first < 0 || last < 0 ? null : last - first,
      unitOf(chart.getPeriod()?.type),
      symbol?.pricePrecision,
      // Overlays are registered once for every chart, so the chart itself says which market it shows (see kline.ts).
      symbol?.countryId === 'us' ? COUNTRIES.us : COUNTRIES.in,
    );
    const text = `${read.change} \u00B7 ${read.percent} \u00B7 ${read.span}`;
    const half = (text.length * CHAR_WIDTH + CHIP_PADDING) / 2;
    const x = Math.min(Math.max((a.x + b.x) / 2, half), Math.max(bounding.width - half, half));
    const top = Math.min(a.y, b.y);
    // Above the box when there is room, below it when there is not.
    const above = top - CHIP_GAP - 10 > 0;
    const y = above ? top - CHIP_GAP - 2 : Math.max(a.y, b.y) + CHIP_GAP + 2;
    return [box, { type: 'text', attrs: { x, y, text, align: 'center', baseline: above ? 'bottom' : 'top' } }];
  },
};
