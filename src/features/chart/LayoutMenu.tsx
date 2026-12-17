import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown, LayoutTemplate, Pencil, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Tip } from '../../app/layout/Tip';
import menu from '../../components/menu.module.css';
import styles from './LayoutMenu.module.css';
import toolbar from './Toolbar.module.css';
import type { Layouts, NameResult } from './useLayouts';

type LayoutActions = Pick<
  Layouts,
  'named' | 'activeNamed' | 'unreadable' | 'isDefault' | 'canReset' | 'saveAsDefault' | 'saveNamed' | 'applyNamed' | 'renameNamed' | 'deleteNamed' | 'resetChart'
>;

interface LayoutMenuProps {
  layouts: LayoutActions;
  /**
   * A fund's chart is kept for that fund alone: there is no default for all funds and no named layout, because both are
   * stocks' (applying a stock's would bring candles and indicators to a NAV). Only *Reset this chart* is offered.
   */
  fund?: boolean;
  /** Where menus are drawn: the workspace's root, so they show in fullscreen. */
  container: HTMLElement | null | undefined;
  /** Says what was done, to screen readers (the workspace's status line). */
  onAnnounce: (message: string) => void;
  /** Tells everyone, on screen, that a save with no other sign went through (a toast). */
  onConfirm: (message: string) => void;
  /**
   * The toolbar has no room for the button, so the "..." menu holds its entry and opens this menu (`open`, `onOpenChange`).
   * The button is kept as the anchor the menu and its panels are placed against, but is out of sight and out of the tab order.
   */
  compact?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Where focus goes when a compact menu closes: the "..." button that opened it. */
  returnFocusTo?: () => HTMLElement | null;
}

const DEFAULT_SAVED = 'Saved as the default chart for stocks without their own layout.';
const MATCHES = 'Matches this chart';
const NOT_LOADED = 'Not loaded';

/** What the panel under the button is asking: a name, or a yes. */
type Panel = { kind: 'saveAs' } | { kind: 'rename'; name: string } | { kind: 'delete'; name: string } | { kind: 'reset' };

interface NameFormProps {
  title: string;
  initial: string;
  submitLabel: string;
  onSubmit: (name: string) => NameResult;
  onDone: () => void;
}

/** A name in a real, labelled field. A name that is refused stays in the field, with the reason beside it. */
function NameForm({ title, initial, submitLabel, onSubmit, onDone }: NameFormProps) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = onSubmit(value);
    if (result.ok) onDone();
    else setError(result.error);
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h2 className={styles.title}>{title}</h2>
      <div className={styles.field}>
        <label htmlFor={inputId} className={styles.fieldLabel}>
          Name
        </label>
        <input
          id={inputId}
          className={styles.input}
          data-autofocus
          type="text"
          value={value}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby={error === null ? undefined : errorId}
          onChange={(event) => {
            setValue(event.target.value);
            setError(null);
          }}
        />
        {error !== null && (
          <p id={errorId} className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className={styles.primary}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

interface ConfirmProps {
  /** The id the panel's `aria-describedby` points to. */
  id: string;
  question: string;
  note?: string;
  keepLabel: string;
  confirmLabel: string;
  onConfirm: () => void;
  onDone: () => void;
}

/** The same Keep / Remove question as "Remove all drawings": it opens on Keep, so a stray Enter loses nothing. */
function Confirm({ id, question, note, keepLabel, confirmLabel, onConfirm, onDone }: ConfirmProps) {
  return (
    <div className={styles.form}>
      <p id={id} className={styles.question}>
        {question}
      </p>
      {note && <p className={styles.note}>{note}</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} data-autofocus onClick={onDone}>
          {keepLabel}
        </button>
        <button
          type="button"
          className={styles.primary}
          onClick={() => {
            onConfirm();
            onDone();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </div>
  );
}

/** What the panel is called, for a screen reader: it opens on a field or a button, with no heading to read first. */
function panelName(panel: Panel | null): string | undefined {
  switch (panel?.kind) {
    case 'saveAs':
      return 'Save as named layout';
    case 'rename':
      return `Rename ${panel.name}`;
    case 'delete':
      return `Remove ${panel.name}`;
    case 'reset':
      return 'Reset this chart';
    case undefined:
      return undefined;
    default: {
      const unreachable: never = panel;
      throw new Error(`Unknown panel: ${JSON.stringify(unreachable)}`);
    }
  }
}

/** The Layout button of the toolbar (design 9.5): save, apply and manage layouts, and reset this chart. */
export function LayoutMenu({ layouts, fund = false, container, onAnnounce, onConfirm, compact = false, open, onOpenChange, returnFocusTo }: LayoutMenuProps) {
  const { named, activeNamed, unreadable, isDefault, canReset } = layouts;
  const [panel, setPanel] = useState<Panel | null>(null);
  // Read when the menu closes, which is after the item that opened a panel has been chosen.
  const panelRef = useRef<Panel | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const leftByPointer = useRef(false);
  const questionId = useId();

  const openPanel = (next: Panel | null) => {
    panelRef.current = next;
    setPanel(next);
  };
  const closePanel = () => openPanel(null);

  const withDone = (message: string, then: () => void) => () => {
    then();
    onAnnounce(message);
  };

  return (
    <Popover.Root open={panel !== null} onOpenChange={(open) => !open && closePanel()}>
      <Popover.Anchor asChild>
        <span className={styles.anchor}>
          <DropdownMenu.Root open={open} onOpenChange={onOpenChange}>
            <Tip label="Saved chart layouts" side="bottom" container={container}>
              <DropdownMenu.Trigger ref={triggerRef} className={compact ? `${toolbar.trigger} ${toolbar.anchorOnly}` : toolbar.trigger} tabIndex={compact ? -1 : undefined}>
                <LayoutTemplate size={14} strokeWidth={1.5} aria-hidden />
                <span className={toolbar.label}>Layout</span>
                <ChevronDown className={toolbar.chevron} size={14} strokeWidth={1.5} aria-hidden />
              </DropdownMenu.Trigger>
            </Tip>
            <DropdownMenu.Portal container={container}>
              <DropdownMenu.Content
                className={`${menu.menu} ${styles.menu}`}
                data-layout-ui
                align={compact ? 'end' : 'start'}
                sideOffset={4}
                collisionPadding={8}
                // A panel that was asked for takes focus itself; any other close puts it back on the button
                // (or, with no button on the bar, on the "..." that opened the menu).
                onCloseAutoFocus={(event) => {
                  if (panelRef.current) {
                    event.preventDefault();
                    return;
                  }
                  if (compact) {
                    event.preventDefault();
                    returnFocusTo?.()?.focus();
                  }
                }}
              >
                {!fund && (
                  <>
                    <DropdownMenu.Item
                      className={`${menu.item} ${menu.spread}`}
                      disabled={unreadable || isDefault}
                      onSelect={() => {
                        // Said once it has landed. When it does not, the shell's notice says so.
                        void layouts.saveAsDefault().then((saved) => {
                          if (saved) onConfirm(DEFAULT_SAVED);
                        });
                      }}
                    >
                      Save as default for all stocks
                      {unreadable ? <span className={styles.hint}>{NOT_LOADED}</span> : isDefault && <span className={styles.hint}>Current default</span>}
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      className={`${menu.item} ${menu.spread}`}
                      disabled={unreadable}
                      onSelect={() => openPanel({ kind: 'saveAs' })}
                    >
                      Save as named layout…
                      {unreadable && <span className={styles.hint}>{NOT_LOADED}</span>}
                    </DropdownMenu.Item>
                    <DropdownMenu.Separator className={menu.separator} />
                    <DropdownMenu.Label className={`${menu.label} ${styles.heading}`} aria-hidden="true">
                      Named layouts
                      {activeNamed !== null && (
                        <span className={styles.matches}>
                          <Check size={12} strokeWidth={1.5} aria-hidden />
                          {MATCHES}
                        </span>
                      )}
                    </DropdownMenu.Label>
                    {named.length === 0 ? (
                      <p className={styles.empty}>None yet. Save the chart as one to bring it back later.</p>
                    ) : (
                      <DropdownMenu.RadioGroup
                        aria-label="Named layouts"
                        value={activeNamed ?? ''}
                        onValueChange={(name) => {
                          layouts.applyNamed(name);
                          onAnnounce(`Applied ${name}`);
                        }}
                      >
                        {named.map(({ name }) => (
                          <div key={name} className={styles.row} role="none">
                            <DropdownMenu.RadioItem
                              className={`${menu.item} ${menu.spread} ${styles.apply}`}
                              value={name}
                              title={name}
                              aria-description={name === activeNamed ? MATCHES : undefined}
                            >
                              <span className={styles.name}>{name}</span>
                              <DropdownMenu.ItemIndicator className={menu.check}>
                                <Check size={14} strokeWidth={1.5} aria-hidden />
                              </DropdownMenu.ItemIndicator>
                            </DropdownMenu.RadioItem>
                            <DropdownMenu.Item
                              className={styles.rowAction}
                              aria-label={`Rename ${name}`}
                              title="Rename"
                              onSelect={() => openPanel({ kind: 'rename', name })}
                            >
                              <Pencil size={14} strokeWidth={1.5} aria-hidden />
                            </DropdownMenu.Item>
                            <DropdownMenu.Item
                              className={styles.rowAction}
                              aria-label={`Delete ${name}`}
                              title="Delete"
                              onSelect={() => openPanel({ kind: 'delete', name })}
                            >
                              <Trash2 size={14} strokeWidth={1.5} aria-hidden />
                            </DropdownMenu.Item>
                          </div>
                        ))}
                      </DropdownMenu.RadioGroup>
                    )}
                    <DropdownMenu.Separator className={menu.separator} />
                  </>
                )}
                <DropdownMenu.Item
                  className={`${menu.item} ${menu.spread}`}
                  disabled={unreadable || !canReset}
                  onSelect={() => openPanel({ kind: 'reset' })}
                >
                  Reset this chart
                  {unreadable ? <span className={styles.hint}>{NOT_LOADED}</span> : !canReset && <span className={styles.hint}>{fund ? 'Already the fund layout' : 'Already the default'}</span>}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </span>
      </Popover.Anchor>
      <Popover.Portal container={container}>
        <Popover.Content
          ref={contentRef}
          className={styles.panel}
          align={compact ? 'end' : 'start'}
          sideOffset={4}
          collisionPadding={8}
          data-layout-ui
          aria-label={panelName(panel)}
          aria-describedby={panel?.kind === 'delete' || panel?.kind === 'reset' ? questionId : undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const target = contentRef.current?.querySelector<HTMLElement>('[data-autofocus]');
            target?.focus();
            if (target instanceof HTMLInputElement) target.select();
          }}
          onInteractOutside={() => {
            leftByPointer.current = true;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!leftByPointer.current) (compact ? returnFocusTo?.() : triggerRef.current)?.focus();
            leftByPointer.current = false;
          }}
        >
          {panel?.kind === 'saveAs' && (
            <NameForm
              title="Save as named layout"
              initial=""
              submitLabel="Save"
              onSubmit={(name) => {
                const result = layouts.saveNamed(name);
                if (result.ok) onAnnounce(`Saved layout ${name.trim()}`);
                return result;
              }}
              onDone={closePanel}
            />
          )}
          {panel?.kind === 'rename' && (
            <NameForm
              key={panel.name}
              title="Rename layout"
              initial={panel.name}
              submitLabel="Rename"
              onSubmit={(name) => {
                const result = layouts.renameNamed(panel.name, name);
                if (result.ok) onAnnounce(`Renamed to ${name.trim()}`);
                return result;
              }}
              onDone={closePanel}
            />
          )}
          {panel?.kind === 'delete' && (
            <Confirm
              id={questionId}
              question={`Remove the layout “${panel.name}”?`}
              keepLabel="Keep"
              confirmLabel="Remove"
              onConfirm={withDone(`Removed ${panel.name}`, () => layouts.deleteNamed(panel.name))}
              onDone={closePanel}
            />
          )}
          {panel?.kind === 'reset' && (
            <Confirm
              id={questionId}
              question={fund ? 'Reset this chart to the fund layout?' : 'Reset this chart to your default layout?'}
              note="Drawings stay. You can undo this."
              keepLabel="Keep"
              confirmLabel="Reset"
              onConfirm={withDone(fund ? 'Chart reset to the fund layout' : 'Chart reset to your default layout', layouts.resetChart)}
              onDone={closePanel}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
