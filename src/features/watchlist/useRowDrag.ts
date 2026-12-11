import { useCallback, useEffect, useState, type DragEvent } from 'react';

/** Our own type, so a drag of selected text or a link never looks like a row being moved. */
export const DRAG_TYPE = 'application/x-finaimine-watch';

/**
 * Reorder by native drag and drop. `keys` are the draggable rows in order; the row above them (the pinned Nifty 50)
 * is a drop target that means "first", never "above". `onMove` is told which row moved and by how many places.
 */
export function useRowDrag(keys: readonly string[], onMove: (from: number, delta: number) => void) {
  const [dragKey, setDragKey] = useState<string | null>(null);
  /** The gap the row would drop into: 0 is above the first row, `keys.length` below the last. */
  const [slot, setSlot] = useState<number | null>(null);

  const from = dragKey === null ? -1 : keys.indexOf(dragKey);
  const landing = slot === null || from === -1 ? null : slot > from ? slot - 1 : slot;
  // Dropping a row where it already is changes nothing, so it gets no marker.
  const marker = landing === null || landing === from ? null : slot;

  const end = useCallback(() => {
    setDragKey(null);
    setSlot(null);
  }, []);

  // A drag that ends anywhere (Escape, dropped outside the list, the source row gone) must not leave the list in drag mode.
  useEffect(() => {
    if (dragKey === null) return;
    document.addEventListener('dragend', end);
    return () => document.removeEventListener('dragend', end);
  }, [dragKey, end]);
  useEffect(() => {
    if (dragKey !== null && from === -1) end();
  }, [dragKey, from, end]);

  const over = (event: DragEvent<HTMLElement>, next: number) => {
    if (dragKey === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setSlot(next);
  };

  return {
    /** Spread onto a draggable row. */
    rowProps(key: string, index: number) {
      const mark = marker === index ? 'before' : marker === index + 1 && index === keys.length - 1 ? 'after' : undefined;
      return {
        draggable: true as const,
        'data-dragging': dragKey === key || undefined,
        'data-drop': mark,
        onDragStart(event: DragEvent<HTMLElement>) {
          if (event.target !== event.currentTarget) return;
          event.dataTransfer.effectAllowed = 'move';
          // Firefox starts no drag without data.
          event.dataTransfer.setData(DRAG_TYPE, key);
          setDragKey(key);
        },
        onDragOver(event: DragEvent<HTMLElement>) {
          const box = event.currentTarget.getBoundingClientRect();
          over(event, event.clientY > box.top + box.height / 2 ? index + 1 : index);
        },
        onDragEnd: end,
      };
    },
    /** Spread onto the pinned row above the draggable ones. */
    pinnedProps: {
      onDragOver: (event: DragEvent<HTMLElement>) => over(event, 0),
    },
    /** Spread onto the list. */
    listProps: {
      onDrop(event: DragEvent<HTMLElement>) {
        if (dragKey === null) return;
        event.preventDefault();
        if (landing !== null && landing !== from) onMove(from, landing - from);
        end();
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSlot(null);
      },
    },
  };
}
