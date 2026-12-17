import * as Popover from '@radix-ui/react-popover';
import { Eye, EyeOff, Lock, LockOpen, Magnet, MousePointer2, Trash2, type LucideProps } from 'lucide-react';
import { memo, useCallback, useId, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent } from 'react';
import { Tip } from '../../app/layout/Tip';
import styles from './DrawingBar.module.css';
import { TOOLS, toolTitle } from './drawingTools';
import type { DrawingTool } from './engine';

interface DrawingBarProps {
  /** The tool being drawn; `null` is the cursor. */
  tool: DrawingTool | null;
  onTool: (tool: DrawingTool | null) => void;
  magnet: boolean;
  onMagnet: (on: boolean) => void;
  locked: boolean;
  onLocked: (on: boolean) => void;
  hidden: boolean;
  onHidden: (on: boolean) => void;
  /** How many drawings there are to remove. */
  count: number;
  onRemoveAll: () => void;
  /** Why the tools are off, when they are (the saved drawings are on their way, or could not be read). */
  unavailable?: string;
  /** Where tips and the confirmation are drawn: the workspace's root, so they show in fullscreen. */
  portalContainer?: HTMLElement | null;
}

interface ItemProps {
  index: number;
  label: string;
  tip: string;
  icon: ComponentType<LucideProps>;
  pressed?: boolean;
  /** Off, but still focusable so the reason can be read. */
  off?: string;
  onClick?: () => void;
  /** Makes the button the trigger of a popover. */
  asPopoverTrigger?: boolean;
}

/**
 * The bar: a column of icon buttons that is one tab stop, moved along with the up and down arrows. Drawn again only when
 * what it shows changes, not for each move of the crosshair that draws the chart's legend.
 */
export const DrawingBar = memo(function DrawingBar({
  tool,
  onTool,
  magnet,
  onMagnet,
  locked,
  onLocked,
  hidden,
  onHidden,
  count,
  onRemoveAll,
  unavailable,
  portalContainer,
}: DrawingBarProps) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const barRef = useRef<HTMLDivElement>(null);
  // On a short chart (the formula editor is open, a phone) the bar scrolls: which way there is more is said by a fade at that edge.
  const [overflow, setOverflow] = useState<'above' | 'below' | 'both' | null>(null);
  const measure = useCallback(() => {
    const el = barRef.current;
    if (!el) return;
    const above = el.scrollTop > 1;
    const below = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setOverflow(above && below ? 'both' : above ? 'above' : below ? 'below' : null);
  }, []);
  useLayoutEffect(() => {
    measure();
    const el = barRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);
  const [stop, setStop] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const confirmId = useId();

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const buttons = refs.current.filter((b): b is HTMLButtonElement => b !== null);
    const at = buttons.findIndex((b) => b === document.activeElement);
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
        next = Math.min(at + 1, buttons.length - 1);
        break;
      case 'ArrowUp':
        next = Math.max(at - 1, 0);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = buttons.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    buttons[next]?.focus();
  };

  const button = ({ index, label, tip, icon: Icon, pressed, off, onClick, asPopoverTrigger }: ItemProps) => {
    const node = (
      <button
        type="button"
        ref={(el) => {
          refs.current[index] = el;
        }}
        className={styles.button}
        aria-label={label}
        aria-pressed={pressed}
        aria-disabled={off === undefined ? undefined : true}
        tabIndex={index === stop ? 0 : -1}
        onFocus={() => setStop(index)}
        onClick={off === undefined ? onClick : undefined}
      >
        <Icon size={16} strokeWidth={1.5} aria-hidden />
      </button>
    );
    return (
      <Tip key={label} label={off ?? tip} side="right" container={portalContainer}>
        {asPopoverTrigger ? <Popover.Trigger asChild>{node}</Popover.Trigger> : node}
      </Tip>
    );
  };

  const toggle = (index: number, label: string, on: boolean, tipOn: string, tipOff: string, change: (on: boolean) => void, icon: ComponentType<LucideProps>) =>
    button({ index, label, tip: on ? tipOn : tipOff, icon, pressed: on, onClick: () => change(!on) });

  const base = TOOLS.length + 1;
  const removeOff = locked ? 'Unlock the drawings to remove them' : count === 0 ? 'No drawings to remove' : undefined;
  const removeIndex = base + 3;

  return (
    <div
      ref={barRef}
      className={styles.bar}
      role="toolbar"
      aria-label="Drawing tools"
      aria-orientation="vertical"
      data-drawing-ui
      data-overflow={overflow ?? undefined}
      onKeyDown={onKeyDown}
      onScroll={measure}
    >
      {button({
        index: 0,
        label: 'Cursor (Esc)',
        tip: 'Cursor (Esc)',
        icon: MousePointer2,
        pressed: tool === null,
        onClick: () => onTool(null),
      })}
      {TOOLS.map((spec, i) => {
        const title = toolTitle(spec);
        return button({
          index: i + 1,
          label: title,
          tip: title,
          icon: spec.icon,
          pressed: tool === spec.tool,
          off: unavailable,
          // The tool being drawn, chosen again, goes back to the cursor.
          onClick: () => onTool(tool === spec.tool ? null : spec.tool),
        });
      })}
      <div className={styles.divider} role="separator" aria-orientation="horizontal" />
      {toggle(base, 'Magnet', magnet, 'Magnet on: points snap to open, high, low and close', 'Magnet: snap points to open, high, low and close', onMagnet, Magnet)}
      {toggle(base + 1, 'Lock all drawings', locked, 'Locked: drawings cannot be selected, moved or deleted', 'Lock all drawings', onLocked, locked ? Lock : LockOpen)}
      {toggle(base + 2, 'Hide all drawings', hidden, 'Drawings are hidden', 'Hide all drawings', onHidden, hidden ? EyeOff : Eye)}
      <Popover.Root open={confirming && removeOff === undefined} onOpenChange={(open) => setConfirming(open && removeOff === undefined)}>
        {button({
          index: removeIndex,
          label: 'Remove all drawings',
          tip: 'Remove all drawings',
          icon: Trash2,
          off: removeOff,
          asPopoverTrigger: true,
        })}
        <Popover.Portal container={portalContainer}>
          <Popover.Content className={styles.confirm} side="right" align="end" sideOffset={8} collisionPadding={8} data-drawing-ui aria-describedby={confirmId}>
            <p id={confirmId} className={styles.question}>
              Remove {count === 1 ? 'this drawing' : `all ${count} drawings`}?
            </p>
            <div className={styles.actions}>
              <button type="button" className={styles.secondary} onClick={() => setConfirming(false)}>
                Keep
              </button>
              <button
                type="button"
                className={styles.primary}
                onClick={() => {
                  setConfirming(false);
                  onRemoveAll();
                }}
              >
                Remove
              </button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
});
