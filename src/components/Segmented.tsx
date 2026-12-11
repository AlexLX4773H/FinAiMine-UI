import * as ToggleGroup from '@radix-ui/react-toggle-group';
import styles from './Segmented.module.css';

export interface SegmentedOption<V extends string> {
  value: V;
  label: string;
  disabled?: boolean;
  /** Spoken name when the visible label is too short to say what it is (e.g. "W" for "Weekly"). */
  name?: string;
  /** A hover hint, and a description for assistive technology: why an option is off, say. */
  hint?: string;
}

interface SegmentedProps<V extends string> {
  /** Names the group for assistive technology, e.g. "Range". */
  label: string;
  value: V;
  onValueChange: (value: V) => void;
  options: ReadonlyArray<SegmentedOption<V>>;
}

/** One choice out of a few, side by side. Arrow keys move between them. */
export function Segmented<V extends string>({ label, value, onValueChange, options }: SegmentedProps<V>) {
  return (
    <ToggleGroup.Root
      type="single"
      className={styles.group}
      aria-label={label}
      value={value}
      // Radix reports "" when the chosen item is pressed again; one option must always stay chosen.
      onValueChange={(next) => {
        const chosen = options.find((o) => o.value === next);
        if (chosen) onValueChange(chosen.value);
      }}
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          className={styles.item}
          value={o.value}
          disabled={o.disabled}
          aria-label={o.name}
          title={o.hint}
        >
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
