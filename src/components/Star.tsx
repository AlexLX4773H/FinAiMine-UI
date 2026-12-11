import { Star as StarIcon } from 'lucide-react';
import type { MouseEvent } from 'react';
// A component reaching into a feature is a layering shortcut, kept on purpose: the Star is only ever the watchlist's
// toggle, and every table and page would otherwise have to wire the same three lines. Revisit if a second kind of
// star appears.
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

interface StarButtonProps {
  id: string;
  kind: 'stock' | 'fund';
  starred: boolean;
  onPress: () => void;
}

function StarButton({ id, kind, starred, onPress }: StarButtonProps) {
  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    onPress();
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

/** Reads and changes the user's watchlist. A press adds when it shows unstarred and removes when it shows starred. */
function WatchlistStar({ kind, id, on, onToggle }: StarProps) {
  const watchlist = useWatchlist();
  const starred = on ?? watchlist.has(kind, id);
  const press = () => {
    if (onToggle) onToggle();
    else if (starred) watchlist.remove(kind, id);
    else watchlist.add(kind, id);
  };
  return <StarButton id={id} kind={kind} starred={starred} onPress={press} />;
}

/**
 * The watchlist toggle. Given only `kind` and `id` it is connected to the user's watchlist. With both `on` and
 * `onToggle` it is a plain button and does not subscribe to saved state at all (a table of fifty rows should not).
 * Starring never activates the row or card it sits in.
 */
export function Star(props: StarProps) {
  const { kind, id, on, onToggle } = props;
  if (on !== undefined && onToggle) return <StarButton id={id} kind={kind} starred={on} onPress={onToggle} />;
  return <WatchlistStar {...props} />;
}
