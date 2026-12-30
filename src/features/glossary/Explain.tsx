import * as Popover from '@radix-ui/react-popover';
import { useCallback, useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { usePref } from '../../lib/prefs/usePref';
import styles from './Explain.module.css';
import { termsFor, type TermId } from './terms';

/** How long the pointer rests on the label before the popover opens, and how long it may be away before it closes. */
const HOVER_OPEN_MS = 400;
const HOVER_CLOSE_MS = 150;

interface ExplainProps {
  term: TermId;
  /** The figure being labelled, if any. A term with a reading turns it into a sentence. */
  value?: number | null;
  /** Where the popover is drawn. Give the fullscreen element when the label can be inside one. */
  container?: HTMLElement | null;
  children: ReactNode;
}

/**
 * A label that explains itself. Wrap a figure's label in it and a first-time investor can find out what it means
 * without leaving the page. Opens on hover (after a pause), on keyboard focus, and on click or tap; Escape closes it.
 * Nothing in the popover takes focus, so tabbing on carries straight past it.
 *
 * It renders a button, so do not place it inside another button, a clickable row or a link: nested interactive
 * elements are invalid and the inner one would swallow the outer one's clicks. Put it on the label beside them.
 */
export function Explain({ term, value, container, children }: ExplainProps) {
  const country = useCountry();
  const [{ explanations }] = usePref('prefs');
  const entry = termsFor(country)[term];
  const reading = entry.read && value != null && Number.isFinite(value) ? entry.read(value) : null;

  const [open, setOpen] = useState(false);
  const titleId = useId();
  const bodyId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const openTimer = useRef<number | undefined>(undefined);
  const closeTimer = useRef<number | undefined>(undefined);
  // A press focuses the button before the click that toggles it, so that focus must not also open it.
  const pressing = useRef(false);
  // Giving focus back to the trigger after Escape must not count as arriving there.
  const returningFocus = useRef(false);

  const clearTimers = useCallback(() => {
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  const hoverIn = (event: PointerEvent) => {
    // Touch has no hover: a tap opens it through the click.
    if (!explanations || event.pointerType === 'touch') return;
    window.clearTimeout(closeTimer.current);
    if (open) return;
    window.clearTimeout(openTimer.current);
    openTimer.current = window.setTimeout(() => setOpen(true), HOVER_OPEN_MS);
  };

  const hoverOut = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    window.clearTimeout(openTimer.current);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), HOVER_CLOSE_MS);
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        clearTimers();
        setOpen(next);
      }}
    >
      <Popover.Trigger
        ref={triggerRef}
        className={styles.trigger}
        data-explain={explanations ? 'on' : 'off'}
        // The popover never takes focus, so it is not announced as a dialog; the description carries the text instead.
        aria-haspopup={undefined}
        aria-describedby={open ? bodyId : undefined}
        onPointerEnter={hoverIn}
        onPointerLeave={hoverOut}
        onPointerDown={() => {
          pressing.current = true;
        }}
        onClick={(event) => {
          pressing.current = false;
          // Enter or Space on a popover that focus already opened would close it again. Only a pointer click toggles.
          if (event.detail === 0 && open) event.preventDefault();
        }}
        onBlur={() => {
          pressing.current = false;
        }}
        onFocus={() => {
          if (pressing.current || returningFocus.current) return;
          clearTimers();
          setOpen(true);
        }}
      >
        {children}
      </Popover.Trigger>
      <Popover.Portal container={container}>
        <Popover.Content
          ref={contentRef}
          className={styles.popover}
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-labelledby={titleId}
          // Hover and focus open it without taking focus from where it is, so Tab carries on from the label.
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={() => {
            // Only when focus is inside the popover: a hover-opened one may sit beside a field the user is typing in.
            const trigger = triggerRef.current;
            if (trigger && contentRef.current?.contains(document.activeElement)) {
              returningFocus.current = true;
              trigger.focus();
              returningFocus.current = false;
            }
          }}
          onPointerEnter={(event) => {
            if (event.pointerType !== 'touch') window.clearTimeout(closeTimer.current);
          }}
          onPointerLeave={hoverOut}
        >
          <p id={titleId} className={styles.title}>
            {entry.label}
          </p>
          <div id={bodyId}>
            <p className={styles.meaning}>{entry.meaning}</p>
            {reading && <p className={styles.reading}>{reading}</p>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
