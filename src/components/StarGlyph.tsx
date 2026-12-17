import { Star as StarIcon } from 'lucide-react';
import styles from './StarGlyph.module.css';

/**
 * The watchlist star, set inside a line of copy ("Star it to keep it here"). It is the same icon the toggle draws, never the
 * text character, which comes from whichever font the browser reaches for. The sentence says "Star", so the icon is for the eye only.
 */
export function StarGlyph() {
  return <StarIcon className={styles.glyph} size={14} strokeWidth={1.5} aria-hidden="true" focusable="false" />;
}
