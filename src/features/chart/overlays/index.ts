import { registerOverlay } from 'klinecharts';
import { measureOverlay } from './measure';
import { rectOverlay } from './rect';
import { textNoteOverlay } from './textNote';

let registered = false;

/** Registers the drawings the library has no overlay for: a rectangle, a text note and a price range measure. */
export function registerDrawingOverlays(): void {
  if (registered) return;
  registered = true;
  [rectOverlay, textNoteOverlay, measureOverlay].forEach((template) => registerOverlay(template));
}
