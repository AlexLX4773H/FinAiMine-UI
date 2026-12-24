import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useShortcut } from '../lib/keys';
import { useFocusTrap } from '../lib/useFocusTrap';
import styles from './Modal.module.css';

interface ModalProps {
  title: string;
  onClose: () => void;
  /** While true it can't be closed: something is being saved. */
  busy?: boolean;
  /** Room for a table. */
  wide?: boolean;
  /** What takes focus back when it closes. Defaults to what had it when the dialog opened. */
  restoreTo?: RefObject<HTMLElement | null>;
  /** The actions, always in view under the content. */
  footer?: ReactNode;
  children: ReactNode;
}

/** A dialog in the middle of the window (all of it on a phone). Holds focus, closes on Esc, on its button or on a click outside. */
export function Modal({ title, onClose, busy = false, wide = false, restoreTo, footer, children }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const opener = useRef(document.activeElement);
  useFocusTrap(ref, true);
  const close = () => {
    if (!busy) onClose();
  };
  useShortcut('escape', close, { allowInFields: true });
  useEffect(() => {
    const target = restoreTo?.current ?? opener.current;
    return () => {
      if (target instanceof HTMLElement && target.isConnected) target.focus();
    };
  }, [restoreTo]);

  return createPortal(
    <>
      <div className={styles.scrim} onClick={close} aria-hidden="true" />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy || undefined}
        tabIndex={-1}
        className={styles.dialog}
        data-wide={wide || undefined}
      >
        <header className={styles.head}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <button type="button" className={styles.close} aria-label="Close" disabled={busy} onClick={close}>
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>
        <div className={styles.body}>{children}</div>
        {footer && <footer className={styles.foot}>{footer}</footer>}
      </div>
    </>,
    document.body,
  );
}
