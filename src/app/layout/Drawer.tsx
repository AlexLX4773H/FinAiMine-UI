import { useRef, type ReactNode } from 'react';
import { useShortcut } from '../../lib/keys';
import { useFocusTrap } from '../../lib/useFocusTrap';
import styles from './Dock.module.css';

interface DrawerProps {
  /** The dialog's name. */
  label: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * A panel that slides over the page from the right, with the page behind it dimmed and out of reach: a dialog that holds
 * focus, closes on Esc or a tap on the dimmed page, and leaves giving focus back to whoever opened it. The dock is one on
 * compact windows, and the phone's Chats list is another.
 */
export function Drawer({ label, onClose, children }: DrawerProps) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, true);
  // Esc closes it from anywhere, not only from inside it (focus can be anywhere once the user clicked or tabbed).
  useShortcut('escape', onClose, { allowInFields: true });
  return (
    <>
      <div data-testid="dock-scrim" className={styles.scrim} onClick={onClose} aria-hidden />
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={styles.drawer}>
        {children}
      </div>
    </>
  );
}
