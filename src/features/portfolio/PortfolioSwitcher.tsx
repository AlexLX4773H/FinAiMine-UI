import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { useId, type MutableRefObject, type RefObject } from 'react';
import button from '../../components/button.module.css';
import menu from '../../components/menu.module.css';
import type { PortfolioItem } from '../../data/contract';
import { ALL_PORTFOLIOS } from '../../data/queries';
import { plural } from './holdings';
import styles from './Portfolio.module.css';

interface PortfolioSwitcherProps {
  portfolios: readonly PortfolioItem[];
  selected: string;
  label: string;
  full: boolean;
  maxPortfolios: number;
  triggerRef: RefObject<HTMLButtonElement>;
  openingDialogRef: MutableRefObject<boolean>;
  onSelect: (id: string) => void;
  onAdd: () => void;
}

/** Dropdown to switch between portfolios (shown as soon as one exists), view all of them together, or add another. */
export function PortfolioSwitcher({
  portfolios,
  selected,
  label,
  full,
  maxPortfolios,
  triggerRef,
  openingDialogRef,
  onSelect,
  onAdd,
}: PortfolioSwitcherProps) {
  const several = portfolios.length > 1;
  const limitId = useId();
  const limitReason = `You have the maximum of ${maxPortfolios} portfolios. Delete one to add another.`;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        ref={triggerRef}
        className={`${button.tool} ${styles.switcher}`}
        aria-label={`Portfolio: ${label}`}
      >
        <span className={styles.switcherName}>{label}</span>
        <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={`${menu.menu} ${styles.switcherMenu}`}
          align="end"
          sideOffset={4}
          onCloseAutoFocus={(event) => {
            if (openingDialogRef.current) {
              openingDialogRef.current = false;
              event.preventDefault();
            }
          }}
        >
          <DropdownMenu.RadioGroup value={selected} onValueChange={onSelect}>
            {several && (
              <DropdownMenu.RadioItem className={`${menu.item} ${styles.switcherItem}`} value={ALL_PORTFOLIOS}>
                <span className={styles.switcherItemMain}>
                  <span className={styles.switcherItemName}>All portfolios</span>
                </span>
                <span className={styles.switcherMark}>
                  <DropdownMenu.ItemIndicator className={menu.check}>
                    <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                  </DropdownMenu.ItemIndicator>
                </span>
              </DropdownMenu.RadioItem>
            )}
            {portfolios.map((p) => (
              <DropdownMenu.RadioItem
                key={p.id}
                className={`${menu.item} ${styles.switcherItem}`}
                value={p.id}
                textValue={p.name}
              >
                <span className={styles.switcherItemMain}>
                  <span className={styles.switcherItemName} title={p.name}>
                    {p.name}
                  </span>
                  <span className={styles.switcherCount}>{plural(p.holdings, 'holding', 'holdings')}</span>
                </span>
                <span className={styles.switcherMark}>
                  <DropdownMenu.ItemIndicator className={menu.check}>
                    <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                  </DropdownMenu.ItemIndicator>
                </span>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className={menu.separator} />
          <DropdownMenu.Item
            className={`${menu.item} ${styles.switcherAdd}`}
            disabled={full}
            aria-describedby={full ? limitId : undefined}
            onSelect={onAdd}
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>
              Add a portfolio
              {full && (
                <span id={limitId} className={styles.switcherLimit}>
                  {limitReason}
                </span>
              )}
            </span>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
