import { Star as StarIcon } from 'lucide-react';
import type { MouseEvent } from 'react';
import styles from './Star.module.css';

interface StarProps {
  kind: 'stock' | 'fund';
  /** The symbol or scheme code. */
  id: string;
  on: boolean;
  onToggle: () => void;
}

/** The watchlist toggle. Starring never activates the row or card it sits in. */
export function Star({ kind, id, on, onToggle }: StarProps) {
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onToggle();
  };
  return (
    <button
      type="button"
      className={styles.star}
      data-kind={kind}
      aria-pressed={on}
      aria-label={on ? `Remove ${id} from watchlist` : `Add ${id} to watchlist`}
      onClick={handleClick}
    >
      {/* Filled when starred, outline when not: the state is a shape as well as a colour. */}
      <StarIcon size={16} strokeWidth={1.5} fill={on ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  );
}
