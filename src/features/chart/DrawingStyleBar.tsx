import { Check, Trash2 } from 'lucide-react';
import { Tip } from '../../app/layout/Tip';
import { Segmented, type SegmentedOption } from '../../components/Segmented';
import styles from './DrawingStyleBar.module.css';
import { LINES, WIDTHS } from './drawingTools';
import type { DrawingLine, DrawingSelection, DrawingStyle } from './engine';
import { SERIES_NAMES } from './indicators/catalog';

interface DrawingStyleBarProps {
  selection: DrawingSelection;
  /** The series palette, in order: the only colours a drawing is offered (never gold, silver, up or down). */
  palette: readonly string[];
  onStyle: (patch: Partial<DrawingStyle>) => void;
  onDelete: () => void;
  /** Where tips are drawn: the workspace's root, so they show in fullscreen. */
  portalContainer?: HTMLElement | null;
}

const WIDTH_OPTIONS: ReadonlyArray<SegmentedOption<string>> = WIDTHS.map((w) => ({
  value: String(w),
  label: String(w),
  name: `Line width ${w}`,
}));
const LINE_OPTIONS: ReadonlyArray<SegmentedOption<DrawingLine>> = LINES.map((l) => ({ value: l.value, label: l.label }));

/** The floating bar of the selected drawing: colour, width, line style, delete. It changes the drawing as each is chosen. */
export function DrawingStyleBar({ selection, palette, onStyle, onDelete, portalContainer }: DrawingStyleBarProps) {
  const { style } = selection;
  return (
    <div className={styles.bar} role="toolbar" aria-label="Selected drawing" data-drawing-ui>
      <div className={styles.colors} role="group" aria-label="Colour">
        {palette.map((color, i) => {
          const chosen = color.toLowerCase() === style.color.toLowerCase();
          const name = SERIES_NAMES[i] ?? `Colour ${i + 1}`;
          return (
            <Tip key={color} label={name} side="bottom" container={portalContainer}>
              <button
                type="button"
                className={styles.swatch}
                style={{ background: color }}
                aria-label={name}
                aria-pressed={chosen}
                onClick={() => onStyle({ color })}
              >
                {chosen && <Check size={14} strokeWidth={2} aria-hidden />}
              </button>
            </Tip>
          );
        })}
      </div>
      {/* A note is words: it has a colour, and no line to give a width or a style to. */}
      {selection.tool !== 'text' && (
        <>
          <Segmented label="Width" value={String(style.width)} onValueChange={(w) => onStyle({ width: Number(w) })} options={WIDTH_OPTIONS} tipContainer={portalContainer} />
          <Segmented label="Line style" value={style.line} onValueChange={(line) => onStyle({ line })} options={LINE_OPTIONS} tipContainer={portalContainer} />
        </>
      )}
      <Tip label="Delete drawing (Del)" side="bottom" container={portalContainer}>
        <button type="button" className={styles.delete} aria-label="Delete drawing (Del)" onClick={onDelete}>
          <Trash2 size={16} strokeWidth={1.5} aria-hidden />
        </button>
      </Tip>
    </div>
  );
}
