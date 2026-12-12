import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { MAX_NOTE_LENGTH } from './drawings';
import type { NoteEdit } from './engine';
import styles from './NoteEditor.module.css';

interface NoteEditorProps {
  edit: NoteEdit;
  /**
   * The words, or `null` when the edit was given up. Called once. `refocus` is true when the keyboard ended it (Enter, Esc),
   * so focus belongs back on the chart; a click or a Tab to another control has put focus where the user meant it.
   */
  onDone: (text: string | null, refocus: boolean) => void;
}

/**
 * The words of a text note, typed where the note sits. It is a plain input: what is typed goes to the note as text, never
 * as HTML (the note is drawn on the canvas), and no key typed here reaches a chart shortcut.
 */
export function NoteEditor({ edit, onDone }: NoteEditorProps) {
  const input = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const [text, setText] = useState(edit.text);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const finish = (result: string | null, refocus: boolean) => {
    if (finished.current) return;
    finished.current = true;
    onDone(result, refocus);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Nothing typed here is the chart's: arrows, plus and minus, Del, Alt T.
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(text, true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(null, true);
    }
  };

  return (
    <input
      ref={input}
      className={styles.input}
      style={{ left: `clamp(0px, ${Math.round(edit.x)}px, calc(100% - 200px))`, top: Math.max(Math.round(edit.y) - 16, 0) }}
      type="text"
      aria-label="Note text"
      placeholder="Type a note"
      maxLength={MAX_NOTE_LENGTH}
      value={text}
      data-drawing-ui
      onChange={(event) => setText(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={() => finish(text, false)}
    />
  );
}
