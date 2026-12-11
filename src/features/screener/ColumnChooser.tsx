import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown } from 'lucide-react';
import menu from '../../components/menu.module.css';
import { usePref } from '../../lib/prefs/usePref';
import type { ScreenerColumnId } from './columnIds';
import styles from './ColumnChooser.module.css';
import { CHOOSABLE_IDS, CHOOSABLE_LABELS, visibleColumnIds } from './columns';

interface ColumnChooserProps {
  /** The columns now in the table. */
  shown: readonly ScreenerColumnId[];
}

/** Which columns the table shows. The choice is saved with the user's other preferences. */
export function ColumnChooser({ shown }: ColumnChooserProps) {
  const [, updatePrefs] = usePref('prefs');

  // A function of the saved list, not of the copy on screen, so two quick changes both land.
  const set = (id: ScreenerColumnId, on: boolean) =>
    updatePrefs((prev) => {
      const next = new Set(visibleColumnIds(prev.screenerColumns));
      if (on) next.add(id);
      else next.delete(id);
      return { ...prev, screenerColumns: visibleColumnIds([...next]) };
    });

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className={styles.trigger}>
        Columns
        <ChevronDown size={14} strokeWidth={1.5} aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={`${menu.menu} ${styles.menu}`} align="end" sideOffset={4} collisionPadding={8}>
          {CHOOSABLE_IDS.map((id) => (
            <DropdownMenu.CheckboxItem
              key={id}
              className={`${menu.item} ${menu.spread}`}
              checked={shown.includes(id)}
              onCheckedChange={(checked) => set(id, checked)}
              // A list of switches: stay open, so several can be changed in one go.
              onSelect={(event) => event.preventDefault()}
            >
              {CHOOSABLE_LABELS[id]}
              <DropdownMenu.ItemIndicator className={menu.check}>
                <Check size={14} strokeWidth={1.5} aria-hidden />
              </DropdownMenu.ItemIndicator>
            </DropdownMenu.CheckboxItem>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
