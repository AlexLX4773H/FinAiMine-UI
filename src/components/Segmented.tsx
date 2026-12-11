import * as ToggleGroup from '@radix-ui/react-toggle-group';
import { Tip } from '../app/layout/Tip';
import styles from './Segmented.module.css';

export interface SegmentedOption<V extends string> {
  value: V;
  label: string;
  disabled?: boolean;
  /** Spoken name when the visible label is too short to say what it is (e.g. "W" for "Weekly"). */
  name?: string;
  /**
   * Why an option is off. It stays focusable (so the reason can be reached by keyboard and by touch) but cannot be chosen.
   * Unlike `disabled`, which takes the option out of reach altogether.
   */
  unavailable?: string;
}

interface SegmentedProps<V extends string> {
  /** Names the group for assistive technology, e.g. "Range". */
  label: string;
  value: V;
  onValueChange: (value: V) => void;
  options: ReadonlyArray<SegmentedOption<V>>;
  /** Where the reason tooltips are drawn; give the fullscreen element when the control can be inside one. */
  tipContainer?: HTMLElement | null;
}

/** One choice out of a few, side by side. Arrow keys move between them. */
export function Segmented<V extends string>({ label, value, onValueChange, options, tipContainer }: SegmentedProps<V>) {
  return (
    <ToggleGroup.Root
      type="single"
      className={styles.group}
      aria-label={label}
      value={value}
      // Radix reports "" when the chosen item is pressed again; one option must always stay chosen.
      onValueChange={(next) => {
        const chosen = options.find((o) => o.value === next);
        if (chosen && chosen.unavailable === undefined) onValueChange(chosen.value);
      }}
    >
      {options.map((o) => {
        const item = (
          <ToggleGroup.Item
            key={o.value}
            className={styles.item}
            value={o.value}
            disabled={o.disabled}
            aria-label={o.name}
            aria-disabled={o.unavailable === undefined ? undefined : true}
          >
            {o.label}
          </ToggleGroup.Item>
        );
        return o.unavailable === undefined ? (
          item
        ) : (
          <Tip key={o.value} label={o.unavailable} side="bottom" container={tipContainer}>
            {item}
          </Tip>
        );
      })}
    </ToggleGroup.Root>
  );
}
