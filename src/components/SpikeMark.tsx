import { VisuallyHidden } from './VisuallyHidden';
import styles from './SpikeMark.module.css';

interface SpikeMarkProps {
  /** What a screen reader says. Pass `false` when the words are already beside it. */
  label?: string | false;
}

/** The delivery-spike marker: the brand's diamond, drawn from its path. Silver here, because it marks the market rather than the security in focus. */
export function SpikeMark({ label = 'Delivery spike' }: SpikeMarkProps) {
  return (
    <span className={styles.mark}>
      <svg className={styles.diamond} viewBox="9 9 46 46" aria-hidden="true" focusable="false">
        <path d="M32 9 L55 32 L32 55 L9 32 Z" fill="currentColor" />
      </svg>
      {label !== false && <VisuallyHidden>{label}</VisuallyHidden>}
    </span>
  );
}
