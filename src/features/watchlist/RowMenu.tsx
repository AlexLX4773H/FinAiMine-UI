import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowDown, ArrowUp, Ellipsis, Trash2 } from 'lucide-react';
import type { MutableRefObject } from 'react';
import menu from '../../components/menu.module.css';
import styles from './WatchlistPanel.module.css';

interface RowMenuProps {
  label: string;
  index: number;
  count: number;
  triggerRef: (el: HTMLButtonElement | null) => void;
  /** Set when an action hands focus elsewhere itself, so the menu does not return it to its button. */
  keepFocus: MutableRefObject<boolean>;
  /** Hands focus to where the action left it; called once the menu has gone, since an open menu holds focus. */
  placeFocus: () => void;
  /** Each returns whether it changed the list (and so took charge of focus). */
  onMove: (delta: number) => boolean;
  onRemove: () => boolean;
}

/** The keyboard route to everything a drag does, and the only way to remove a row. */
export function RowMenu({ label, index, count, triggerRef, keepFocus, placeFocus, onMove, onRemove }: RowMenuProps) {
  const act = (run: () => boolean) => () => {
    keepFocus.current = run();
  };
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger ref={triggerRef} className={styles.menuButton} aria-label={`Actions for ${label}`}>
        <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={menu.menu}
          align="end"
          sideOffset={4}
          onCloseAutoFocus={(event) => {
            if (!keepFocus.current) return;
            keepFocus.current = false;
            event.preventDefault();
            placeFocus();
          }}
        >
          <DropdownMenu.Item className={menu.item} disabled={index === 0} onSelect={act(() => onMove(-1))}>
            <ArrowUp size={14} strokeWidth={1.5} aria-hidden />
            Move up
          </DropdownMenu.Item>
          <DropdownMenu.Item className={menu.item} disabled={index === count - 1} onSelect={act(() => onMove(1))}>
            <ArrowDown size={14} strokeWidth={1.5} aria-hidden />
            Move down
          </DropdownMenu.Item>
          <DropdownMenu.Item className={menu.item} onSelect={act(onRemove)}>
            <Trash2 size={14} strokeWidth={1.5} aria-hidden />
            Remove
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
