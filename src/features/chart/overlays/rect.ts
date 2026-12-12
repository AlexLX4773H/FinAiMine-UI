import type { OverlayTemplate } from 'klinecharts';
import { RECT_OVERLAY } from './names';

/** A rectangle between two corners. Its colours come from the `rect` style (the chart's, or the drawing's own). */
export const rectOverlay: OverlayTemplate = {
  name: RECT_OVERLAY,
  totalStep: 3,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ coordinates }) => {
    if (coordinates.length < 2) return [];
    const [a, b] = coordinates;
    return {
      type: 'rect',
      attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) },
      styles: { style: 'stroke_fill' },
    };
  },
};
