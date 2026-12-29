import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { clampPanelWidth, PANEL_RESIZE_STEP, type PanelSide } from './panelWidths';
import styles from './ResizeHandle.module.css';

const RESIZING_ATTR = 'data-panel-resizing';

interface DragState {
  pointerId: number;
  startX: number;
  startWidth: number;
  currentWidth: number;
  moved: boolean;
  target: HTMLDivElement;
}

interface ResizeHandleProps {
  side: PanelSide;
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  /** Updates the displayed width while dragging (`null` clears the preview). */
  onPreview: (width: number | null) => void;
  /** Persists a finished resize (drag end, keyboard step, or double-click). */
  onCommit: (width: number) => void;
  /** Turns the grid transition off while dragging. */
  onDraggingChange: (dragging: boolean) => void;
}

/** Vertical drag and keyboard separator on a side bar's inner border. */
export function ResizeHandle({
  side,
  label,
  value,
  min,
  max,
  defaultValue,
  onPreview,
  onCommit,
  onDraggingChange,
}: ResizeHandleProps) {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<DragState | null>(null);
  const frameRef = useRef<number | null>(null);
  const pendingWidthRef = useRef<number | null>(null);
  const maxRef = useRef(max);
  maxRef.current = max;
  const onPreviewRef = useRef(onPreview);
  onPreviewRef.current = onPreview;
  const onDraggingChangeRef = useRef(onDraggingChange);
  onDraggingChangeRef.current = onDraggingChange;
  const escapeListenerRef = useRef<((event: globalThis.KeyboardEvent) => void) | null>(null);

  const finishDrag = useCallback(() => {
    const active = dragRef.current;
    if (!active) return;
    dragRef.current = null;
    pendingWidthRef.current = null;
    if (frameRef.current !== null) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    if (escapeListenerRef.current) {
      document.removeEventListener('keydown', escapeListenerRef.current, true);
      escapeListenerRef.current = null;
    }
    document.documentElement.removeAttribute(RESIZING_ATTR);
    try {
      active.target.releasePointerCapture?.(active.pointerId);
    } catch {
      // Capture may already have been released by the browser.
    }
    setDragging(false);
    onDraggingChangeRef.current(false);
    onPreviewRef.current(null);
  }, []);

  useEffect(() => finishDrag, [finishDrag]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragRef.current !== null) return;
    event.preventDefault();
    const target = event.currentTarget;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: value,
      currentWidth: value,
      moved: false,
      target,
    };
    const onEscape = (keyEvent: globalThis.KeyboardEvent) => {
      if (keyEvent.key !== 'Escape' || !dragRef.current) return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      finishDrag();
    };
    escapeListenerRef.current = onEscape;
    document.addEventListener('keydown', onEscape, true);
    document.documentElement.setAttribute(RESIZING_ATTR, 'true');
    setDragging(true);
    onDraggingChange(true);
    target.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;
    if (!active || event.pointerId !== active.pointerId) return;
    const dx = event.clientX - active.startX;
    if (dx === 0 && !active.moved) return;
    const candidate = side === 'sidebar' ? active.startWidth + dx : active.startWidth - dx;
    const next = clampPanelWidth(side, candidate, maxRef.current);
    active.moved = true;
    active.currentWidth = next;
    pendingWidthRef.current = next;
    if (frameRef.current === null) {
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null;
        if (dragRef.current && pendingWidthRef.current !== null) {
          onPreviewRef.current(pendingWidthRef.current);
        }
      });
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;
    if (!active || event.pointerId !== active.pointerId) return;
    const finalWidth = pendingWidthRef.current ?? active.currentWidth;
    const shouldCommit = active.moved && finalWidth !== active.startWidth;
    finishDrag();
    if (shouldCommit) onCommit(finalWidth);
  };

  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;
    if (!active || event.pointerId !== active.pointerId) return;
    finishDrag();
  };

  const onDoubleClick = () => {
    if (dragRef.current !== null) finishDrag();
    onCommit(defaultValue);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const direction = side === 'sidebar' ? 1 : -1;
    let next: number | null = null;
    if (event.key === 'ArrowLeft') {
      next = clampPanelWidth(side, value - direction * PANEL_RESIZE_STEP, max);
    } else if (event.key === 'ArrowRight') {
      next = clampPanelWidth(side, value + direction * PANEL_RESIZE_STEP, max);
    } else if (event.key === 'Home') {
      next = min;
    } else if (event.key === 'End') {
      next = max;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      onCommit(defaultValue);
      return;
    }
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (next !== value) onCommit(next);
  };

  return (
    <div
      className={styles.handle}
      data-side={side}
      data-dragging={dragging ? 'true' : undefined}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${value} pixels wide`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
    />
  );
}
