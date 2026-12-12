import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, Ellipsis, Maximize2, Minimize2, Redo2, Undo2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Tip } from '../../app/layout/Tip';
import menu from '../../components/menu.module.css';
import { Segmented, type SegmentedOption } from '../../components/Segmented';
import type { ChartType, Interval, RangeKey } from '../../lib/prefs/schema';
import { rangeAvailable, unavailableReason, type Bar } from './bars';
import styles from './Toolbar.module.css';

/** What the overflow menu says on a phone, where the drawing column is not shown. */
const DRAWING_TOOLS_NOTE = 'Drawing tools need a larger screen.';

const RANGES: readonly RangeKey[] = ['1M', '3M', '6M', 'YTD', '1Y', '3Y', '5Y', 'All'];

const INTERVALS: ReadonlyArray<SegmentedOption<Interval>> = [
  { value: 'D', label: 'D', name: 'Daily' },
  { value: 'W', label: 'W', name: 'Weekly' },
  { value: 'M', label: 'M', name: 'Monthly' },
];

const TYPES: ReadonlyArray<{ value: ChartType; label: string }> = [
  { value: 'candles', label: 'Candles' },
  { value: 'line', label: 'Line' },
  { value: 'area', label: 'Area' },
];

interface IconButtonProps {
  label: string;
  tip: string;
  pressed?: boolean;
  /** Off, but still focusable so the reason can be read: a plain `disabled` button never shows its tooltip. */
  unavailable?: boolean;
  onClick?: () => void;
  container: HTMLElement | null | undefined;
  children: ReactNode;
}

function IconButton({ label, tip, pressed, unavailable = false, onClick, container, children }: IconButtonProps) {
  return (
    <Tip label={tip} side="bottom" container={container}>
      <button
        type="button"
        className={styles.icon}
        aria-label={label}
        aria-pressed={pressed}
        aria-disabled={unavailable || undefined}
        onClick={unavailable ? undefined : onClick}
      >
        {children}
      </button>
    </Tip>
  );
}

interface ToolbarProps {
  /** The whole daily history: it decides which ranges are on. */
  bars: Bar[];
  range: RangeKey;
  onRange: (range: RangeKey) => void;
  interval: Interval;
  onInterval: (interval: Interval) => void;
  type: ChartType;
  onType: (type: ChartType) => void;
  fullscreen: boolean;
  canFullscreen: boolean;
  onFullscreen: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** The window is too narrow for the drawing column (design 9.2): the overflow menu says so. */
  drawingToolsHidden?: boolean;
  /** The bars are shown as a table instead of the chart. Both props, or neither: without them the menu has no such item. */
  tableView?: boolean;
  onTableView?: (on: boolean) => void;
  /** The indicator menu, which owns its own trigger. */
  indicators?: ReactNode;
  /** The button that opens the formula editor. */
  formula?: ReactNode;
  /** The compare popover, which owns its own trigger. */
  compare?: ReactNode;
  /** The layout menu, which owns its own trigger. */
  layouts?: ReactNode;
  /**
   * Where menus and tooltips are drawn. They default to the page, which a fullscreen element hides,
   * so the workspace passes its own root.
   */
  portalContainer?: HTMLElement | null;
}

/** The chart's controls: how far back, which bars, what to draw, and the indicators. */
export function Toolbar({
  bars,
  range,
  onRange,
  interval,
  onInterval,
  type,
  onType,
  fullscreen,
  canFullscreen,
  onFullscreen,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  drawingToolsHidden = false,
  tableView = false,
  onTableView,
  indicators,
  formula,
  compare,
  layouts,
  portalContainer,
}: ToolbarProps) {
  const reason = unavailableReason(bars);
  const rangeOptions: SegmentedOption<RangeKey>[] = RANGES.map((value) => {
    const off = !rangeAvailable(bars, value);
    return { value, label: value, unavailable: off ? reason : undefined };
  });
  const typeLabel = TYPES.find((t) => t.value === type)?.label ?? '';

  return (
    <div className={styles.toolbar}>
      <Segmented label="Range" value={range} onValueChange={onRange} options={rangeOptions} tipContainer={portalContainer} />
      <Segmented label="Interval" value={interval} onValueChange={onInterval} options={INTERVALS} />
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className={styles.trigger} aria-label={`Chart type: ${typeLabel}`}>
          {typeLabel}
          <ChevronDown size={14} strokeWidth={1.5} aria-hidden />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal container={portalContainer}>
          <DropdownMenu.Content className={menu.menu} align="start" sideOffset={4} collisionPadding={8}>
            <DropdownMenu.RadioGroup value={type} onValueChange={(next) => onType(next as ChartType)}>
              {TYPES.map((t) => (
                <DropdownMenu.RadioItem key={t.value} className={`${menu.item} ${menu.spread}`} value={t.value}>
                  {t.label}
                  <DropdownMenu.ItemIndicator className={menu.check}>
                    <Check size={14} strokeWidth={1.5} aria-hidden />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {indicators}
      {formula}
      {compare}
      {layouts}
      <div className={styles.end}>
        <IconButton
          label="Undo"
          tip={canUndo ? 'Undo (Ctrl Z)' : 'Nothing to undo'}
          unavailable={!canUndo}
          onClick={onUndo}
          container={portalContainer}
        >
          <Undo2 size={16} strokeWidth={1.5} aria-hidden />
        </IconButton>
        <IconButton
          label="Redo"
          tip={canRedo ? 'Redo (Ctrl Shift Z)' : 'Nothing to redo'}
          unavailable={!canRedo}
          onClick={onRedo}
          container={portalContainer}
        >
          <Redo2 size={16} strokeWidth={1.5} aria-hidden />
        </IconButton>
        <IconButton
          label="Fullscreen"
          tip={canFullscreen ? (fullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen') : "This browser can't show the chart fullscreen"}
          pressed={fullscreen}
          unavailable={!canFullscreen}
          onClick={onFullscreen}
          container={portalContainer}
        >
          {fullscreen ? <Minimize2 size={16} strokeWidth={1.5} aria-hidden /> : <Maximize2 size={16} strokeWidth={1.5} aria-hidden />}
        </IconButton>
        {(drawingToolsHidden || onTableView) && (
          <DropdownMenu.Root>
            <Tip label="More" side="bottom" container={portalContainer}>
              <DropdownMenu.Trigger className={styles.icon} aria-label="More">
                <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
              </DropdownMenu.Trigger>
            </Tip>
            <DropdownMenu.Portal container={portalContainer}>
              <DropdownMenu.Content className={menu.menu} align="end" sideOffset={4} collisionPadding={8}>
                {onTableView && (
                  <DropdownMenu.CheckboxItem
                    className={`${menu.item} ${menu.spread}`}
                    checked={tableView}
                    onCheckedChange={onTableView}
                  >
                    View as table
                    <DropdownMenu.ItemIndicator className={menu.check}>
                      <Check size={14} strokeWidth={1.5} aria-hidden />
                    </DropdownMenu.ItemIndicator>
                  </DropdownMenu.CheckboxItem>
                )}
                {drawingToolsHidden && <DropdownMenu.Label className={menu.label}>{DRAWING_TOOLS_NOTE}</DropdownMenu.Label>}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        )}
      </div>
    </div>
  );
}
