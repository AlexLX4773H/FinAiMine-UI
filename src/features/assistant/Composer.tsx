import {
  forwardRef,
  memo,
  useId,
  useImperativeHandle,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { useMoney } from '../../lib/money';
import {
  COMPOSER_LABEL,
  composerPlaceholder,
  COUNTER_FROM_CHARS,
  MAX_QUESTION_CHARS,
  SEND,
  STOP,
} from './copy';
import styles from './Composer.module.css';

/** Text handed back after a send that never started. A new `nonce` is a new hand-back. */
export interface RestoredDraft {
  text: string;
  nonce: number;
}

interface ComposerProps {
  /** A turn is going: the button stops it, and Enter sends nothing. */
  running: boolean;
  /** The model is not running: nothing can be sent. */
  blocked: boolean;
  /** The AI (or Data auth) service is unreachable: disable the input itself too. */
  inputDisabled?: boolean;
  restored: RestoredDraft | null;
  onSend: (text: string) => void;
  onStop: () => void;
}

/**
 * The box to ask in. Enter sends, Shift+Enter adds a line, and the box is emptied the moment the question goes. The button
 * is Send, and while a turn runs it is Stop (the same button, so a keyboard user keeps their place).
 */
export const Composer = memo(
  forwardRef<HTMLTextAreaElement, ComposerProps>(function Composer(
    { running, blocked, inputDisabled = false, restored, onSend, onStop },
    ref,
  ) {
    const country = useCountry();
    const { num } = useMoney();
    const [draft, setDraft] = useState('');
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const appliedNonce = useRef<number | null>(null);
    const counterId = useId();
    useImperativeHandle(ref, () => inputRef.current as HTMLTextAreaElement);

    // A question that could not be sent is put back, in front of anything typed since, and the box takes focus.
    useEffect(() => {
      if (!restored || appliedNonce.current === restored.nonce) return;
      appliedNonce.current = restored.nonce;
      setDraft((current) => (current ? `${restored.text}\n${current}` : restored.text));
      inputRef.current?.focus();
    }, [restored]);

    const canSend = draft.trim().length > 0 && !blocked && !running;
    const showCounter = draft.length >= COUNTER_FROM_CHARS;

    // The box grows with its text, up to its own limit, and scrolls past that.
    useLayoutEffect(() => {
      const input = inputRef.current;
      if (!input) return;
      input.style.height = 'auto';
      if (input.scrollHeight > 0) input.style.height = `${input.scrollHeight}px`;
    }, [draft]);

    const submit = () => {
      const text = draft.trim();
      if (!text || blocked || running) return;
      setDraft('');
      onSend(text);
    };

    const onChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
      setDraft(event.target.value.slice(0, MAX_QUESTION_CHARS));
    };

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
      event.preventDefault();
      submit();
    };

    const onSubmit = (event: FormEvent) => {
      event.preventDefault();
      if (running) return;
      submit();
    };

    return (
      <form className={styles.form} onSubmit={onSubmit}>
        <div className={styles.box}>
          <textarea
            aria-label={COMPOSER_LABEL}
            ref={inputRef}
            className={styles.input}
            rows={1}
            value={draft}
            disabled={inputDisabled}
            maxLength={MAX_QUESTION_CHARS}
            placeholder={composerPlaceholder(country)}
            aria-describedby={showCounter ? counterId : undefined}
            onChange={onChange}
            onKeyDown={onKeyDown}
          />
          <button
            type={running ? 'button' : 'submit'}
            className={`${styles.button} ${running ? styles.stop : styles.send}`}
            disabled={!running && !canSend}
            onClick={running ? onStop : undefined}
          >
            {running ? STOP : SEND}
          </button>
        </div>
        {showCounter && (
          <p id={counterId} className={styles.counter}>
            {num(draft.length)} / {num(MAX_QUESTION_CHARS)}
          </p>
        )}
      </form>
    );
  }),
);
