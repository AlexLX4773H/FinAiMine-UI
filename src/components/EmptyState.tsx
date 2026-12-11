import type { ReactNode } from 'react';
import styles from './EmptyState.module.css';

interface EmptyStateProps {
  /** One short line naming what is empty. */
  title?: string;
  /** What to do next. */
  children: ReactNode;
  /** The next action as a control, when there is one. */
  action?: ReactNode;
}

/** Nothing to show yet, and what to do about it. Not an error: it carries no alarm colour. */
export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className={styles.empty}>
      {title && <p className={styles.title}>{title}</p>}
      <p className={styles.message}>{children}</p>
      {action && <div className={styles.action}>{action}</div>}
    </div>
  );
}
