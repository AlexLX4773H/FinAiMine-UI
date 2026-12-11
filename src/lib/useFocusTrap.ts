import { useEffect, type RefObject } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]',
].join(',');

/**
 * What Tab can reach. A roving-tabindex widget (Radix tabs) marks its inactive items tabindex="-1", and its tablist
 * element is itself tabindex 0 but only hands focus on to the selected item, so it is not a stop of its own. Inactive
 * panels are `hidden` and cannot take focus either.
 */
function tabbables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && el.getAttribute('role') !== 'tablist' && !el.closest('[hidden]'),
  );
}

/**
 * While `active`, moves focus into `container` and keeps Tab and Shift Tab cycling inside it. Focus starts on the
 * selected tab trigger if there is one (focusing an inactive trigger would select it), otherwise on the container
 * itself, which therefore needs `tabIndex={-1}`. It does not close anything or give focus back: the caller owns both.
 */
export function useFocusTrap(container: RefObject<HTMLElement | null>, active: boolean): void {
  useEffect(() => {
    const root = container.current;
    if (!active || !root) return;

    if (!root.contains(document.activeElement)) {
      (root.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? root).focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = tabbables(root);
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || current === root || !root.contains(current))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || !root.contains(current))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [container, active]);
}
