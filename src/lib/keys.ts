import { useEffect, useRef } from 'react';

// Input types that do not take typed text.
const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** True where a key press is meant for text entry: text-like inputs, textareas, selects and contenteditable. */
export function isTypingTarget(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(el.type);
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  return el.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

interface Combo {
  key: string;
  mod: boolean;
  alt: boolean;
  shift: boolean;
}

/** "mod+b" is Ctrl B or Cmd B; "alt+t" is Alt T; the last part is the key. */
function parseCombo(combo: string): Combo {
  const parts = combo.toLowerCase().split('+');
  // A trailing "+" is the plus key itself ("mod++" splits to ["mod", "", ""]).
  const key = parts[parts.length - 1] === '' ? '+' : parts[parts.length - 1];
  return { key, mod: parts.includes('mod'), alt: parts.includes('alt'), shift: parts.includes('shift') };
}

function matches(event: KeyboardEvent, combo: Combo): boolean {
  return (
    event.key.toLowerCase() === combo.key &&
    (event.ctrlKey || event.metaKey) === combo.mod &&
    event.altKey === combo.alt &&
    event.shiftKey === combo.shift
  );
}

export interface ShortcutOptions {
  /** Fire even while a text field has focus. Off by default so typing never triggers a shortcut. */
  allowInFields?: boolean;
  /** When false nothing is listened for, so nothing is prevented either. Default true. */
  enabled?: boolean;
}

/** Calls `handler` when `combo` is pressed (not while a key is held down), and prevents the browser's own action for it. */
export function useShortcut(combo: string, handler: () => void, opts: ShortcutOptions = {}): void {
  const latest = useRef(handler);
  latest.current = handler;
  const { allowInFields = false, enabled = true } = opts;

  useEffect(() => {
    if (!enabled) return;
    const parsed = parseCombo(combo);
    const onKeyDown = (event: KeyboardEvent) => {
      // Something earlier (an open tooltip or menu dismissing itself on Esc) has already handled this key.
      if (event.defaultPrevented || event.repeat || !matches(event, parsed)) return;
      if (!allowInFields && isTypingTarget(event.target instanceof Element ? event.target : null)) return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [combo, allowInFields, enabled]);
}
