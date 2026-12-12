import { ChevronDown } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import styles from './Section.module.css';

interface SectionProps {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/**
 * One collapsible section of the Details dock. The heading is a real disclosure button (`aria-expanded`,
 * `aria-controls`); a folded body is `hidden`, so it is out of the tab order and the reading order too.
 * Anything with its own button (an `Explain`) goes in the body, never in this heading.
 */
export function Section({ title, open, onToggle, children }: SectionProps) {
  const headingId = useId();
  const bodyId = useId();
  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.heading}>
        <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <span className={styles.title}>{title}</span>
          <ChevronDown className={styles.chevron} size={14} strokeWidth={1.5} aria-hidden />
        </button>
      </h2>
      <div id={bodyId} className={styles.body} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
