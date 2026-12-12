import type { OverlayTemplate } from 'klinecharts';
import { TEXT_OVERLAY } from './names';

/** The words of a note: its `extendData`, plain text. They are drawn on the canvas, never put in the page as HTML. */
export function noteText(extendData: unknown): string {
  return typeof extendData === 'string' ? extendData : '';
}

/** A note at one point. It draws nothing until it has words. */
export const textNoteOverlay: OverlayTemplate<unknown> = {
  name: TEXT_OVERLAY,
  totalStep: 2,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  createPointFigures: ({ coordinates, overlay }) => {
    const text = noteText(overlay.extendData);
    if (coordinates.length === 0 || text === '') return [];
    return { type: 'text', attrs: { x: coordinates[0].x, y: coordinates[0].y, text, align: 'left', baseline: 'middle' } };
  },
};
