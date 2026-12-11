import type { ReactNode } from 'react';
import styles from './VisuallyHidden.module.css';

interface VisuallyHiddenProps {
  children: ReactNode;
  /** A `div` when the content is a block, such as a table; a `span` is only valid around text. */
  as?: 'span' | 'div';
}

/** Content for screen readers only: it takes no room on the page. */
export function VisuallyHidden({ children, as: Tag = 'span' }: VisuallyHiddenProps) {
  return <Tag className={styles.hidden}>{children}</Tag>;
}
