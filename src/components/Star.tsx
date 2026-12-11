import { Star as StarIcon } from 'lucide-react';
import type { MouseEvent } from 'react';
import { useWatchlist } from '../features/watchlist/useWatchlist';
import styles from './Star.module.css';

interface StarProps {
  kind: 'stock' | 'fund';
  /** The symbol or scheme code. */
  id: string;
  /** Overrides the watchlist: whether the item shows as starred. */
  on?: boolean;
  /** Overrides the watchlist: what a press does. */
  onToggle?: () => void;
}

/**
 * The watchlist toggle. Given only `kind` and `id` it reads and changes the user's watchlist itself.
 * Starring never activates the row or card it sits in.
 */
export function Star({ kind, id, on, onToggle }: StarProps) {
  const watchlist = useWatchlist();
  const starred = on ?? watchlist.has(kind, id);
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (onToggle) onToggle();
    else watchlist.toggle(kind, id);
  };
  return (
    <button
      type="button"
      className={styles.star}
      data-kind={kind}
      aria-pressed={starred}
      aria-label={starred ? `Remove ${id} from watchlist` : `Add ${id} to watchlist`}
      onClick={handleClick}
    >
      {/* Filled when starred, outline when not: the state is a shape as well as a colour. */}
      <StarIcon size={16} strokeWidth={1.5} fill={starred ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  );
}
