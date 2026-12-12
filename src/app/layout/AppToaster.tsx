import { Toaster } from 'sonner';
import styles from './AppToaster.module.css';

/**
 * The one Toaster (design 14): a short confirmation for something that leaves no other sign, such as a saved default.
 * Its colours, radius and shadow are the app's tokens; sonner's own live region (polite) announces each one.
 */
export function AppToaster() {
  return (
    <Toaster
      theme="dark"
      position="bottom-right"
      visibleToasts={1}
      duration={5000}
      closeButton
      className={styles.toaster}
      // Resolved on the list itself, where the stylesheet sets the offset: higher on phones, clear of the bottom bar.
      offset={{ right: 'var(--toast-edge)', bottom: 'var(--toast-bottom)' }}
      mobileOffset={{ right: 'var(--toast-edge)', left: 'var(--toast-edge)', bottom: 'var(--toast-bottom)' }}
      toastOptions={{ classNames: { toast: styles.toast, closeButton: styles.close } }}
    />
  );
}
