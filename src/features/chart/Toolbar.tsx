import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChartArea, ChartCandlestick, ChartLine, ChevronDown, Ellipsis, Maximize2, Minimize2, Redo2, Undo2, type LucideIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Tip } from '../../app/layout/Tip';
import menu from '../../components/menu.module.css';
import { RangePicker, type RangePickerOption } from '../../components/RangePicker';
import { Segmented, type SegmentedOption } from '../../components/Segmented';
import { FUND_RANGE_KEYS, RANGE_KEYS, type ChartType, type Interval, type RangeKey } from '../../lib/prefs/schema';
import { intervalUnavailableReason, rangeAvailable, rangeUnavailableReason, type Bar } from './bars';
import styles from './Toolbar.module.css';

/** What the overflow menu says on a phone, where the drawing column is not shown. */
const DRAWING_TOOLS_NOTE = 'Drawing tools need a larger screen.';

const INTERVALS: ReadonlyArray<SegmentedOption<Interval>> = [
  { value: 'D', label: 'D', name: 'Daily' },
  { value: 'W', label: 'W', name: 'Weekly' },
  { value: 'M', label: 'M', name: 'Monthly' },
];

const TYPES: ReadonlyArray<{ value: ChartType; label: string; Icon: LucideIcon }> = [
  { value: 'candles', label: 'Candles', Icon: ChartCandlestick },
  { value: 'line', label: 'Line', Icon: ChartLine },
  { value: 'area', label: 'Area', Icon: ChartArea },
];

/**
 * The widths of the toolbar at which its buttons give up their words and keep their icons (container queries in
 * Toolbar.module.css, the same numbers, written there as one less). All four labelled buttons need about 1110px. The formula
 * and compare buttons (the ones that make the chart the user's own) keep their words down to 840px, which is what the bar
 * has at 1440px with the dock open: under COMPACT_BELOW the layout button and undo and redo move into the overflow menu to
 * make the room. A fund's bar has fewer buttons and keeps all its words down to 820px. The one-row floor at 1200px wins over the words.
 */
export const ICON_ONLY_BELOW = 1110;
export const CORE_ICON_ONLY_BELOW = 840;
export const REDUCED_ICON_ONLY_BELOW = 820;

/**
 * The 13 range buttons need about 480px on their own. Below these widths the RangePicker switches to a dropdown button
 * so the toolbar stays on one row without dropping Formula or Compare's words.
 */
export const RANGE_DROPDOWN_BELOW = 1280;
export const REDUCED_RANGE_DROPDOWN_BELOW = 960;

/**
 * Under this width (a phone) the bar is two rows that fill, not three with a button stranded on the last: the ranges and the
 * overflow menu share the first, the rest the second. For that the chart type and fullscreen move into the overflow menu too
 * (a phone browser rarely has fullscreen for a page anyway).
 */
export const PHONE_BELOW = 440;

/**
 * Under this width the stock bar cannot hold every button with words, so the layout button and undo and redo go into the
 * overflow menu (it keeps their shortcuts) and the bar spends the room on Formula and Compare's words.
 */
export const COMPACT_BELOW = 970;

/** Under this width undo and redo move into the overflow menu on a fund's bar too (the 1200 to 1279 band); fullscreen stays on the bar. */
export const NARROW_BELOW = 800;

/** What the layout slot of the toolbar is told. */
export interface LayoutSlot {
  /** The layout button is not on the bar: it is anchored out of sight, and opened from the overflow menu. */
  compact: boolean;
  /** Only set while compact: the menu is then opened from outside its button. */
  open: boolean | undefined;
  onOpenChange: (open: boolean) => void;
  /** The overflow menu's button, where focus goes when the layout menu closes. */
  returnFocusTo: () => HTMLElement | null;
}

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
  /** Why 1D and 2D intraday ranges are off (e.g. older server or no intraday prices yet). */
  intradayUnavailable?: string;
  /** The window is too narrow for the drawing column (design 9.2): the overflow menu says so. */
  drawingToolsHidden?: boolean;
  /**
   * A fund's NAV has one bar size and one type, so the interval and the chart type are not offered: the bar is reduced to
   * the ranges, the formula, Compare and Layout.
   */
  reduced?: boolean;
  /** The bars are shown as a table instead of the chart. Both props, or neither: without them the menu has no such item. */
  tableView?: boolean;
  onTableView?: (on: boolean) => void;
  /** The indicator menu, which owns its own trigger. */
  indicators?: ReactNode;
  /** The button that opens the formula editor. */
  formula?: ReactNode;
  /** The compare popover, which owns its own trigger. */
  compare?: ReactNode;
  /** The layout menu, which owns its own trigger. Told whether it has to be opened from the overflow menu. */
  layouts?: (slot: LayoutSlot) => ReactNode;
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
  intradayUnavailable,
  drawingToolsHidden = false,
  reduced = false,
  tableView = false,
  onTableView,
  indicators,
  formula,
  compare,
  layouts,
  portalContainer,
}: ToolbarProps) {
  const keys = reduced ? FUND_RANGE_KEYS : RANGE_KEYS;
  const rangeOptions: RangePickerOption<RangeKey>[] = keys.map((value) => {
    if (!reduced && (value === '1D' || value === '2D')) {
      return { value, label: value, unavailable: intradayUnavailable };
    }
    const off = !rangeAvailable(bars, value);
    return { value, label: value, unavailable: off ? rangeUnavailableReason(bars, value) : undefined };
  });
  const intervalOptions: SegmentedOption<Interval>[] = INTERVALS.map((o) => ({
    ...o,
    unavailable: intervalUnavailableReason(o.value, range),
  }));
  const current = TYPES.find((t) => t.value === type);
  const typeLabel = current?.label ?? '';
  const TypeIcon = current?.Icon ?? ChartCandlestick;

  // How wide the bar has to work in. A container that has no width yet (before layout) counts as wide.
  const barRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [phone, setPhone] = useState(false);
  const [wide, setWide] = useState(true);
  const [rangeWide, setRangeWide] = useState(true);
  // The overflow menu's button, and the layout menu that it opens when the bar has no room for the layout button.
  const moreRef = useRef<HTMLButtonElement>(null);
  const [layoutsOpen, setLayoutsOpen] = useState(false);
  const openLayoutsNext = useRef(false);
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return undefined;
    const measure = () => {
      const width = el.clientWidth;
      if (width > 0) {
        setNarrow(width < NARROW_BELOW);
        setPhone(width < PHONE_BELOW);
        setWide(width >= COMPACT_BELOW);
        setRangeWide(width >= (reduced ? REDUCED_RANGE_DROPDOWN_BELOW : RANGE_DROPDOWN_BELOW));
      }
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [reduced]);

  // A fund's bar has fewer buttons and never runs short of room before its words are gone, so it keeps Layout on the bar.
  const compact = !reduced && !wide;
  const undoInMenu = narrow || compact;
  const layoutSlot = (isCompact: boolean): LayoutSlot => ({
    compact: isCompact,
    open: isCompact ? layoutsOpen : undefined,
    onOpenChange: setLayoutsOpen,
    returnFocusTo: () => moreRef.current,
  });

  return (
    <div className={styles.bar} ref={barRef} data-reduced={reduced ? 'true' : undefined}>
    <div className={styles.toolbar} data-chart-toolbar data-phone={phone ? 'true' : undefined}>
      <RangePicker
        label="Range"
        value={range}
        onValueChange={onRange}
        options={rangeOptions}
        compact={!rangeWide}
        portalContainer={portalContainer}
      />
      {!reduced && (
        <Segmented
          label="Interval"
          value={interval}
          onValueChange={onInterval}
          options={intervalOptions}
          tipContainer={portalContainer}
        />
      )}
      {!reduced && !phone && (
      <DropdownMenu.Root>
        <Tip label="Chart type" side="bottom" container={portalContainer}>
          <DropdownMenu.Trigger className={styles.trigger} aria-label={`Chart type: ${typeLabel}`}>
            <TypeIcon className={styles.iconOnly} size={14} strokeWidth={1.5} aria-hidden />
            <span className={styles.label}>{typeLabel}</span>
            <ChevronDown className={styles.chevron} size={14} strokeWidth={1.5} aria-hidden />
          </DropdownMenu.Trigger>
        </Tip>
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
      )}
      {indicators}
      {formula}
      {compare}
      {!compact && layouts?.(layoutSlot(false))}
      <div className={styles.end}>
        {!undoInMenu && (
          <>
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
          </>
        )}
        {!phone && (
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
        )}
        {compact && <span className={styles.layoutSlot}>{layouts?.(layoutSlot(true))}</span>}
        {(drawingToolsHidden || onTableView || undoInMenu || phone) && (
          <DropdownMenu.Root>
            <Tip label="More" side="bottom" container={portalContainer}>
              <DropdownMenu.Trigger ref={moreRef} className={styles.icon} aria-label="More">
                <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
              </DropdownMenu.Trigger>
            </Tip>
            <DropdownMenu.Portal container={portalContainer}>
              <DropdownMenu.Content
                className={menu.menu}
                align="end"
                sideOffset={4}
                collisionPadding={8}
                // The layout menu is opened once this one has finished closing and put focus back, so the two do not fight over it.
                onCloseAutoFocus={(event) => {
                  if (!openLayoutsNext.current) return;
                  openLayoutsNext.current = false;
                  event.preventDefault();
                  setLayoutsOpen(true);
                }}
              >
                {phone && !reduced && (
                  <>
                    <DropdownMenu.Label className={menu.label}>Chart type</DropdownMenu.Label>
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
                    <DropdownMenu.Separator className={menu.separator} />
                  </>
                )}
                {phone && (
                  <>
                    <DropdownMenu.CheckboxItem
                      className={`${menu.item} ${menu.spread}`}
                      checked={fullscreen}
                      disabled={!canFullscreen}
                      onCheckedChange={onFullscreen}
                    >
                      Fullscreen
                      <DropdownMenu.ItemIndicator className={menu.check}>
                        <Check size={14} strokeWidth={1.5} aria-hidden />
                      </DropdownMenu.ItemIndicator>
                    </DropdownMenu.CheckboxItem>
                    <DropdownMenu.Separator className={menu.separator} />
                  </>
                )}
                {compact && (
                  <>
                    <DropdownMenu.Item
                      className={`${menu.item} ${menu.spread}`}
                      aria-haspopup="menu"
                      onSelect={() => {
                        openLayoutsNext.current = true;
                      }}
                    >
                      Layout…
                    </DropdownMenu.Item>
                    <DropdownMenu.Separator className={menu.separator} />
                  </>
                )}
                {undoInMenu && (
                  <>
                    <DropdownMenu.Item
                      className={`${menu.item} ${menu.spread}`}
                      disabled={!canUndo}
                      aria-keyshortcuts="Control+Z"
                      onSelect={onUndo}
                    >
                      Undo
                      <span className={menu.hint}>Ctrl Z</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      className={`${menu.item} ${menu.spread}`}
                      disabled={!canRedo}
                      aria-keyshortcuts="Control+Shift+Z Control+Y"
                      onSelect={onRedo}
                    >
                      Redo
                      <span className={menu.hint}>Ctrl Shift Z</span>
                    </DropdownMenu.Item>
                    {(onTableView || drawingToolsHidden) && <DropdownMenu.Separator className={menu.separator} />}
                  </>
                )}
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
    </div>
  );
}
