import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import menu from './menu.module.css';
import styles from './RangePicker.module.css';
import { Segmented, type SegmentedOption } from './Segmented';

export interface RangePickerOption<V extends string> {
  value: V;
  label: string;
  name?: string;
  unavailable?: string;
}

interface RangePickerProps<V extends string> {
  /** Names the group or dropdown for assistive technology, e.g. "Range". */
  label: string;
  value: V;
  onValueChange: (value: V) => void;
  options: ReadonlyArray<RangePickerOption<V>>;
  /**
   * When true, render as a dropdown button; when false, render as the Segmented control.
   * When omitted, the picker measures its parent container synchronously before paint.
   */
  compact?: boolean;
  /** Minimum parent width required for the Segmented control when self-measuring. */
  segmentedMinWidth?: number;
  /** Horizontal alignment of the dropdown menu relative to its trigger. */
  align?: 'start' | 'end';
  /** Where menus and tooltips are drawn; pass the fullscreen root when inside one. */
  portalContainer?: HTMLElement | null;
}

function estimateSegmentedWidth<V extends string>(options: ReadonlyArray<RangePickerOption<V>>): number {
  const items = options.reduce((sum, o) => sum + Math.max(32, Math.ceil(o.label.length * 7.5 + 16)), 0);
  return items + Math.max(0, options.length - 1) * 2 + 6;
}

/**
 * Picks one range from a list: the existing Segmented control when there is room,
 * otherwise a dropdown button with radio items. Unavailable options remain reachable
 * by keyboard with their reason in both forms and cannot be chosen.
 */
export function RangePicker<V extends string>({
  label,
  value,
  onValueChange,
  options,
  compact,
  segmentedMinWidth,
  align = 'start',
  portalContainer,
}: RangePickerProps<V>) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [measuredCompact, setMeasuredCompact] = useState(false);
  const needed = segmentedMinWidth ?? estimateSegmentedWidth(options);

  useLayoutEffect(() => {
    if (compact !== undefined) return undefined;
    const parent = anchorRef.current?.parentElement;
    if (!parent) return undefined;
    const measure = () => {
      const width = parent.clientWidth;
      if (width > 0) setMeasuredCompact(width < needed);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(parent);
    return () => observer.disconnect();
  }, [compact, needed]);

  const useDropdown = compact ?? measuredCompact;
  const current = options.find((o) => o.value === value);
  const currentLabel = current?.label ?? value;
  const segmentedOptions: ReadonlyArray<SegmentedOption<V>> = options.map((o) => ({
    value: o.value,
    label: o.label,
    name: o.name,
    unavailable: o.unavailable,
  }));

  const body = useDropdown ? (
    <DropdownMenu.Root>
      {/* No tooltip: focus comes back here after each choice, and it would then cover the price or the legend. */}
      <DropdownMenu.Trigger className={styles.trigger} aria-label={`${label}: ${currentLabel}`} data-range-trigger="">
        <span>{currentLabel}</span>
        <ChevronDown className={styles.chevron} size={14} strokeWidth={1.5} aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal container={portalContainer}>
        <DropdownMenu.Content
          className={`${menu.menu} ${styles.menu}`}
          align={align}
          sideOffset={4}
          collisionPadding={8}
        >
          <DropdownMenu.RadioGroup
            value={value}
            onValueChange={(next) => {
              const chosen = options.find((o) => o.value === next);
              if (chosen && chosen.unavailable === undefined) onValueChange(chosen.value);
            }}
          >
            {options.map((o) => {
              const off = o.unavailable !== undefined;
              return (
                <DropdownMenu.RadioItem
                  key={o.value}
                  className={`${menu.item} ${menu.spread} ${off ? styles.itemUnavailable : ''}`}
                  value={o.value}
                  aria-disabled={off ? true : undefined}
                  aria-label={o.name}
                  data-unavailable={off ? 'true' : undefined}
                  onSelect={off ? (event) => event.preventDefault() : undefined}
                >
                  <span className={styles.optionMain}>
                    <span>{o.label}</span>
                    {off && <span className={styles.reason}>{o.unavailable}</span>}
                  </span>
                  <DropdownMenu.ItemIndicator className={menu.check}>
                    <Check size={14} strokeWidth={1.5} aria-hidden />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              );
            })}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  ) : (
    <Segmented
      label={label}
      value={value}
      onValueChange={onValueChange}
      options={segmentedOptions}
      tipContainer={portalContainer}
    />
  );

  if (compact !== undefined) return body;
  return (
    <span ref={anchorRef} style={{ display: 'inline-flex', minWidth: 0 }}>
      {body}
    </span>
  );
}
