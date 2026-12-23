import { MessagesSquare, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Drawer } from '../../app/layout/Drawer';
import { useServiceStatus } from '../../app/services/serviceStatus';
import { ChatsPanel } from './ChatsPanel';
import styles from './PhoneChats.module.css';
import { CHATS_CLOSE, CHATS_TAB } from './copy';

const ICON_SIZE = 16;
const ICON_STROKE = 1.5;

/**
 * Below 960px there is no dock, so the chat list is a button in the page's header that opens it in the same drawer the dock
 * becomes on compact windows. Choosing a chat opens it and closes the drawer; leaving by Esc, the Close button or the dimmed
 * page gives focus back to the button.
 */
export function PhoneChats() {
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  const unavailable = aiUnavailable || dataUnavailable;
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();

  // A chat picked from the list (or a delete that moves off the open one) changes the address: the list has done its job.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (unavailable) setOpen(false);
  }, [unavailable]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={styles.button}
        disabled={unavailable}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <MessagesSquare size={ICON_SIZE} strokeWidth={ICON_STROKE} aria-hidden />
        {CHATS_TAB}
      </button>
      {open && (
        <Drawer label={CHATS_TAB} onClose={close}>
          <div className={styles.panel}>
            <div className={styles.header}>
              <span className={styles.title}>{CHATS_TAB}</span>
              <button type="button" className={styles.close} aria-label={CHATS_CLOSE} onClick={close}>
                <X size={ICON_SIZE} strokeWidth={ICON_STROKE} aria-hidden />
              </button>
            </div>
            <div className={styles.content}>
              <ChatsPanel />
            </div>
          </div>
        </Drawer>
      )}
    </>
  );
}
