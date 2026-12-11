import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, Maximize2, Minimize2, Redo2, Undo2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Tip } from '../../app/layout/Tip';
import menu from '../../components/menu.module.css';
import { Segmented, type SegmentedOption } from '../../components/Segmented';
import type { ChartType, Interval, RangeKey } from '../../lib/prefs/schema';
import { rangeAvailable, unavailableReason, type Bar } from './bars';
import styles from './Toolbar.module.css';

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

const LATER = 'Coming in a later release';

interface IconButtonProps {
  label: string;
  tip: string;
  pressed?: boolean;
  /** Off, but still focusable so the reason can be read: a plain `disabled` button never shows its tooltip. */
  unavailable?: boolean;
  onClick?: () => void;
  children: ReactNode;
}

function IconButton({ label, tip, pressed, unavailable = false, onClick, children }: IconButtonProps) {
  return (
    <Tip label={tip} side="bottom">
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
}

/** The chart's controls: how far back, which bars, what to draw. Indicators, formulas and layouts join it in later tasks. */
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
}: ToolbarProps) {
  const reason = unavailableReason(bars);
  const rangeOptions: SegmentedOption<RangeKey>[] = RANGES.map((value) => {
    const off = !rangeAvailable(bars, value);
    return { value, label: value, disabled: off, hint: off ? reason : undefined };
  });
  const typeLabel = TYPES.find((t) => t.value === type)?.label ?? '';

  return (
    <div className={styles.toolbar}>
      <Segmented label="Range" value={range} onValueChange={onRange} options={rangeOptions} />
      <Segmented label="Interval" value={interval} onValueChange={onInterval} options={INTERVALS} />
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className={styles.trigger} aria-label={`Chart type: ${typeLabel}`}>
          {typeLabel}
          <ChevronDown size={14} strokeWidth={1.5} aria-hidden />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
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
      <div className={styles.end}>
        <IconButton label="Undo" tip={LATER} unavailable>
          <Undo2 size={16} strokeWidth={1.5} aria-hidden />
        </IconButton>
        <IconButton label="Redo" tip={LATER} unavailable>
          <Redo2 size={16} strokeWidth={1.5} aria-hidden />
        </IconButton>
        <IconButton
          label="Fullscreen"
          tip={canFullscreen ? (fullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen') : "This browser can't show the chart fullscreen"}
          pressed={fullscreen}
          unavailable={!canFullscreen}
          onClick={onFullscreen}
        >
          {fullscreen ? <Minimize2 size={16} strokeWidth={1.5} aria-hidden /> : <Maximize2 size={16} strokeWidth={1.5} aria-hidden />}
        </IconButton>
      </div>
    </div>
  );
}
