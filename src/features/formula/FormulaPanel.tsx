import * as Popover from '@radix-ui/react-popover';
import { Check, X } from 'lucide-react';
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { useCountry } from '../../app/country/CountryContext';
import { Tip } from '../../app/layout/Tip';
import { Segmented } from '../../components/Segmented';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import type { SavedFormula } from '../../lib/prefs/schema';
import { useDebouncedValue } from '../../lib/useDebouncedValue';
import { usePref } from '../../lib/prefs/usePref';
import { SERIES_NAMES as COLOUR_NAMES } from '../chart/indicators/catalog';
import { seriesPalette } from '../chart/theme';
import { compile } from './compile';
import { MAX_FORMULA_LENGTH } from './errors';
import { usesSeries } from './parse';
import {
  applySuggestion,
  duplicateOf,
  errorSnippet,
  formulaLabel,
  highlight,
  normalizeName,
  suggestionsAt,
  type Part,
  type PartKind,
  type Suggestion,
} from './editor';
import styles from './FormulaPanel.module.css';

/** How long after the last keystroke the chart and the error follow it. */
export const PREVIEW_DELAY_MS = 250;
/** How long typing must pause before a screen reader is told how many suggestions there are: not once for each key. */
export const SUGGESTION_NOTE_DELAY_MS = 500;
/** The panel starts this tall (design 9.3); the separator moves it between the limits. */
export const PANEL_HEIGHT = 220;
export const PANEL_MIN_HEIGHT = 160;
export const PANEL_MAX_HEIGHT = 480;
const RESIZE_STEP = 16;
const MAX_NAME_LENGTH = 40;
const EXAMPLE = '(close - sma(close, 50)) / atr(14)';

const PLOT_IN = [
  { value: 'own', label: 'New pane' },
  { value: 'price', label: 'Price pane' },
] as const;
const STYLES = [
  { value: 'line', label: 'Line' },
  { value: 'histogram', label: 'Histogram' },
] as const;
const WIDTHS = [
  { value: '1', label: '1', name: 'Line width 1' },
  { value: '2', label: '2', name: 'Line width 2' },
] as const;

interface FormulaPanelProps {
  /** Draws the formula as a temporary line on the chart, or takes it away (`null`). It is never a step in the history. */
  onPreview: (formula: SavedFormula | null) => void;
  /** Plots the formula on the chart as one step. `saved` says whether it has also been kept in My formulas. */
  onPlot: (formula: SavedFormula, saved: boolean) => void;
  /** Esc or the close button: the workspace takes the panel away and gives focus back to what opened it. */
  onClose: () => void;
  /** The colour a formula starts with: the next free one of the series palette. */
  defaultColor: string;
  /** Where the suggestion list is drawn: the workspace root, so it shows in fullscreen. */
  container: HTMLElement | null;
  id: string;
}

const KIND_CLASS: Record<PartKind, string> = {
  number: styles.number,
  field: styles.field,
  function: styles.function,
  name: styles.name,
  op: styles.op,
  punct: styles.punct,
  space: '',
  other: styles.other,
};

/** The coloured copy of the text that sits under the input, with the character an error points at marked. */
function Mirror({ parts, errorAt }: { parts: Part[]; errorAt: number | null }): ReactNode {
  let offset = 0;
  return parts.map((part, i) => {
    const start = offset;
    offset += part.text.length;
    const hit = errorAt !== null && errorAt >= start && errorAt < offset ? errorAt - start : -1;
    if (hit < 0) {
      return (
        <span key={i} className={KIND_CLASS[part.kind]}>
          {part.text}
        </span>
      );
    }
    return (
      <Fragment key={i}>
        <span className={KIND_CLASS[part.kind]}>
          {part.text.slice(0, hit)}
          <span className={styles.errorChar}>{part.text[hit]}</span>
          {part.text.slice(hit + 1)}
        </span>
      </Fragment>
    );
  });
}

interface Settled {
  name: string;
  expr: string;
  plotIn: SavedFormula['plotIn'];
  style: SavedFormula['style'];
  color: string;
  width: SavedFormula['width'];
}

/** The formula editor: a non-modal panel under the chart, with a live preview and the way to keep what is written. */
export function FormulaPanel({ onPreview, onPlot, onClose, defaultColor, container, id }: FormulaPanelProps) {
  const country = useCountry();
  const [library, updateLibrary, libraryStatus] = usePref('formulas');
  const palette = useMemo(() => seriesPalette(), []);
  const [name, setName] = useState('');
  const [expr, setExpr] = useState('');
  const [plotIn, setPlotIn] = useState<SavedFormula['plotIn']>('own');
  const [style, setStyle] = useState<SavedFormula['style']>('line');
  const [color, setColor] = useState(defaultColor);
  const [width, setWidth] = useState<SavedFormula['width']>(1);
  const [height, setHeight] = useState(PANEL_HEIGHT);
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(0);
  const [nameError, setNameError] = useState<string | null>(null);
  // Set once someone tries to plot: an empty box is only a problem then.
  const [tried, setTried] = useState(false);
  const live: Settled = { name, expr, plotIn, style, color, width };
  const [settled, setSettled] = useState<Settled>(live);

  const nameRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLPreElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const drag = useRef<{ y: number; height: number } | null>(null);
  const previewRef = useRef(onPreview);
  previewRef.current = onPreview;
  // What the chart last drew: it stays while the text is wrong, and is drawn again on a chart that was rebuilt.
  const drawn = useRef<SavedFormula | null>(null);

  const nameId = useId();
  const nameErrorId = useId();
  const listId = useId();
  const errorId = useId();
  const hintId = useId();
  const optionId = (index: number) => `${listId}-${index}`;

  // The chart and the error follow the typing after a pause, not on every key.
  useEffect(() => {
    const timer = setTimeout(() => setSettled({ name, expr, plotIn, style, color, width }), PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [name, expr, plotIn, style, color, width]);

  const checked = useMemo(() => (settled.expr.trim() === '' ? null : compile(settled.expr, country)), [settled.expr, country]);

  // Only a formula that parses is drawn. While the text is wrong (mid-typing) the last good one stays, and the error
  // says what is wrong; an empty box has nothing to show.
  useEffect(() => {
    if (checked?.ok) {
      drawn.current = {
        name: formulaLabel(settled.name, settled.expr),
        expr: settled.expr,
        plotIn: settled.plotIn,
        color: settled.color,
        width: settled.width,
        style: settled.style,
      };
      onPreview(drawn.current);
    } else if (checked === null && drawn.current) {
      drawn.current = null;
      onPreview(null);
    }
  }, [checked, settled, onPreview]);
  // A new `onPreview` is a rebuilt chart, which is told again what to draw.
  useEffect(() => {
    if (drawn.current) onPreview(drawn.current);
  }, [onPreview]);
  // Closing the panel takes the preview with it.
  useEffect(() => () => previewRef.current(null), []);

  useEffect(() => {
    boxRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    const at = pendingCaret.current;
    if (at === null) return;
    pendingCaret.current = null;
    boxRef.current?.setSelectionRange(at, at);
  });

  const suggestions = suggestionsAt(expr, caret, country);
  const items = suggestions.items;
  const listOpen = focused && !dismissed && items.length > 0;
  const current = Math.min(active, items.length - 1);
  const suggestionNote = useDebouncedValue(
    listOpen ? `${items.length} ${items.length === 1 ? 'suggestion' : 'suggestions'}` : '',
    SUGGESTION_NOTE_DELAY_MS,
  );

  const parts = useMemo(() => highlight(expr), [expr]);
  // A word still being typed, with suggestions open, is not yet a mistake.
  const problem = useMemo(() => {
    if (listOpen) return null;
    if (settled.expr.trim() === '') return tried ? { message: 'Type a formula to plot.', pos: null } : null;
    if (checked && !checked.ok) return { message: checked.error.message, pos: checked.error.pos };
    if (!country.hasDelivery && usesSeries(settled.expr, 'delivery_pct')) {
      return { message: "This figure isn't available for US stocks.", pos: null };
    }
    return null;
  }, [listOpen, settled.expr, checked, tried, country.hasDelivery]);
  // The marked character is only right while the text is the text that was checked.
  const errorAt = problem?.pos != null && settled.expr === expr ? problem.pos - 1 : null;
  const snippet = problem?.pos != null ? errorSnippet(settled.expr, problem.pos) : null;

  const accept = (suggestion: Suggestion) => {
    const next = applySuggestion(expr, suggestions, suggestion);
    setExpr(next.text);
    setCaret(next.caret);
    pendingCaret.current = next.caret;
    setDismissed(true);
    setActive(0);
  };

  const onChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    // A formula is one expression: a pasted line break is a space.
    const text = event.target.value.replace(/\r?\n/g, ' ');
    setExpr(text);
    setCaret(event.target.selectionStart);
    setDismissed(false);
    setActive(0);
  };

  const onSelect = (event: SyntheticEvent<HTMLTextAreaElement>) => setCaret(event.currentTarget.selectionStart);

  const onBoxKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    switch (event.key) {
      case 'ArrowDown':
        if (listOpen) {
          event.preventDefault();
          setActive(Math.min(current + 1, items.length - 1));
        }
        break;
      case 'ArrowUp':
        if (listOpen) {
          event.preventDefault();
          setActive(Math.max(current - 1, 0));
        }
        break;
      case 'Enter':
        event.preventDefault();
        if (listOpen && items[current]) accept(items[current]);
        break;
      default:
    }
  };

  /** What can be plotted from the box, or what is wrong with it (shown at once, not after the pause). */
  const readFormula = (): SavedFormula | null => {
    setTried(true);
    setSettled(live);
    const result = expr.trim() === '' ? null : compile(expr, country);
    if (result === null || !result.ok) {
      boxRef.current?.focus();
      return null;
    }
    if (!country.hasDelivery && usesSeries(expr, 'delivery_pct')) {
      boxRef.current?.focus();
      return null;
    }
    // Named from the box as it is now, not as it was when the preview last settled.
    return { name: formulaLabel(name, expr), expr, plotIn, color, width, style };
  };

  const applyOnce = () => {
    const formula = readFormula();
    if (formula) onPlot(formula, false);
  };

  const save = () => {
    const formula = readFormula();
    const wanted = normalizeName(name);
    let problemWithName: string | null = null;
    if (wanted === '') {
      problemWithName = 'Give the formula a name to save it.';
    } else {
      const same = duplicateOf(library.items, wanted);
      if (same) problemWithName = `You already have a formula called ${same.name}.`;
    }
    setNameError(problemWithName);
    if (problemWithName !== null) {
      nameRef.current?.focus();
      return;
    }
    if (!formula) return;
    const kept: SavedFormula = { ...formula, name: wanted };
    // Checked again against the list as it is when this is applied: another tab may have saved the same name meanwhile.
    updateLibrary((prev) => (duplicateOf(prev.items, wanted) ? prev : { items: [...prev.items, kept] }));
    onPlot(kept, true);
  };

  const onPanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // A list that was open took the Esc already (it prevents the default).
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      onClose();
    }
  };

  const resizeTo = useCallback((next: number) => setHeight(Math.min(Math.max(next, PANEL_MIN_HEIGHT), PANEL_MAX_HEIGHT)), []);

  const onSeparatorKey = (event: KeyboardEvent<HTMLDivElement>) => {
    // The panel grows upward, so Up makes it taller.
    const moves: Record<string, number> = {
      ArrowUp: Math.min(height + RESIZE_STEP, PANEL_MAX_HEIGHT),
      ArrowDown: Math.max(height - RESIZE_STEP, PANEL_MIN_HEIGHT),
      Home: PANEL_MIN_HEIGHT,
      End: PANEL_MAX_HEIGHT,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    resizeTo(moves[event.key]);
  };
  const onDragStart = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = { y: event.clientY, height };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onDragMove = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) resizeTo(drag.current.height + (drag.current.y - event.clientY));
  };
  const onDragEnd = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  const loading = libraryStatus === 'loading';
  const describedBy = problem ? errorId : hintId;
  const fieldsHint = country.hasDelivery
    ? `open, high, low, close, volume, delivery_pct, ${country.indexField}`
    : `open, high, low, close, volume, ${country.indexField}`;
  const hint =
    expr.trim() === ''
      ? `Fields: ${fieldsHint}. Type a letter to see the functions.`
      : 'Shown on the chart. Apply once plots it; Save also keeps it in My formulas.';

  return (
    <section
      id={id}
      className={styles.panel}
      style={{ height }}
      aria-label="Formula editor"
      data-formula-ui=""
      onKeyDown={onPanelKeyDown}
    >
      <div
        className={styles.separator}
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label="Resize formula editor"
        aria-valuemin={PANEL_MIN_HEIGHT}
        aria-valuemax={PANEL_MAX_HEIGHT}
        aria-valuenow={height}
        aria-valuetext={`${height} pixels tall`}
        onKeyDown={onSeparatorKey}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      />
      <div className={styles.body}>
        <div className={styles.header}>
          <h2 className={styles.title}>Formula</h2>
          <div className={styles.actions}>
            <button type="button" className={styles.secondary} onClick={applyOnce}>
              Apply once
            </button>
            <Tip label="Your saved formulas are loading" side="top" container={container} muted={!loading}>
              <button type="button" className={styles.primary} aria-disabled={loading || undefined} onClick={loading ? undefined : save}>
                Save
              </button>
            </Tip>
            <button type="button" className={styles.close} aria-label="Close formula editor" onClick={onClose}>
              <X size={16} strokeWidth={1.5} aria-hidden />
            </button>
          </div>
        </div>

        <Popover.Root open={listOpen} onOpenChange={(open) => !open && setDismissed(true)}>
          <Popover.Anchor asChild>
            <div className={styles.editor} data-invalid={problem?.pos != null ? 'true' : undefined}>
              <pre className={styles.mirror} ref={mirrorRef} aria-hidden="true">
                <Mirror parts={parts} errorAt={errorAt} />
              </pre>
              <textarea
                ref={boxRef}
                className={styles.input}
                aria-label="Formula expression"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={listOpen}
                aria-controls={listOpen ? listId : undefined}
                aria-activedescendant={listOpen ? optionId(current) : undefined}
                aria-invalid={problem !== null}
                aria-describedby={describedBy}
                placeholder={EXAMPLE}
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={MAX_FORMULA_LENGTH}
                value={expr}
                onChange={onChange}
                onSelect={onSelect}
                onKeyUp={onSelect}
                onClick={onSelect}
                onKeyDown={onBoxKeyDown}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onScroll={(event) => {
                  if (mirrorRef.current) {
                    mirrorRef.current.scrollTop = event.currentTarget.scrollTop;
                    mirrorRef.current.scrollLeft = event.currentTarget.scrollLeft;
                  }
                }}
              />
            </div>
          </Popover.Anchor>
          <Popover.Portal container={container}>
            <Popover.Content
              className={styles.list}
              // It is a list belonging to the input, not a dialog: the input keeps focus and names it.
              role="presentation"
              side="bottom"
              align="start"
              sideOffset={4}
              collisionPadding={8}
              onOpenAutoFocus={(event) => event.preventDefault()}
              onCloseAutoFocus={(event) => event.preventDefault()}
            >
              <div id={listId} role="listbox" aria-label="Suggestions">
                {items.map((item, i) => (
                  <div
                    key={item.name}
                    id={optionId(i)}
                    role="option"
                    aria-selected={i === current}
                    data-active={i === current ? 'true' : undefined}
                    data-kind={item.kind}
                    className={styles.option}
                    // The input keeps focus: a click takes the suggestion and the caret stays where it was put.
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseMove={() => setActive(i)}
                    onClick={() => accept(item)}
                  >
                    <span className={styles.optionName}>{item.name}</span>
                    <span className={styles.optionKind}>{item.kind}</span>
                    <span className={styles.optionDetail}>{item.detail}</span>
                  </div>
                ))}
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        <div className={styles.feedback}>
          {problem ? (
            <>
              <p id={errorId} className={styles.error} role="alert">
                {problem.message}
              </p>
              {snippet && problem.pos !== null && (
                <pre className={styles.snippet} aria-hidden="true">
                  {snippet.text}
                  {'\n'}
                  <span data-testid="formula-caret" data-pos={problem.pos}>
                    {' '.repeat(snippet.offset)}^
                  </span>
                </pre>
              )}
            </>
          ) : (
            <p id={hintId} className={styles.hint}>
              {hint}
            </p>
          )}
        </div>

        <div className={styles.options}>
          <div className={styles.group}>
            <label htmlFor={nameId} className={styles.label}>
              Name
            </label>
            <input
              id={nameId}
              ref={nameRef}
              className={styles.nameInput}
              type="text"
              maxLength={MAX_NAME_LENGTH}
              autoComplete="off"
              spellCheck={false}
              placeholder="To keep it"
              value={name}
              aria-invalid={nameError !== null}
              aria-describedby={nameError === null ? undefined : nameErrorId}
              onChange={(event) => {
                setName(event.target.value);
                setNameError(null);
              }}
            />
            {nameError !== null && (
              <p id={nameErrorId} className={styles.error} role="alert">
                {nameError}
              </p>
            )}
          </div>
          <div className={styles.group}>
            <span className={styles.label} aria-hidden="true">
              Plot in
            </span>
            <Segmented label="Plot in" value={plotIn} options={PLOT_IN} onValueChange={setPlotIn} />
          </div>
          <div className={styles.group}>
            <span className={styles.label} aria-hidden="true">
              Style
            </span>
            <Segmented label="Style" value={style} options={STYLES} onValueChange={setStyle} />
          </div>
          <div className={styles.group}>
            <span className={styles.label} aria-hidden="true">
              Colour
            </span>
            <div className={styles.swatches} role="radiogroup" aria-label="Colour">
              {palette.map((colour, i) => {
                const on = color.toLowerCase() === colour.toLowerCase();
                return (
                  <button
                    key={colour}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={COLOUR_NAMES[i]}
                    className={styles.swatch}
                    style={{ background: colour }}
                    onClick={() => setColor(colour)}
                  >
                    {on && <Check size={14} strokeWidth={2} aria-hidden />}
                  </button>
                );
              })}
            </div>
          </div>
          {style === 'line' && (
            <div className={styles.group}>
              <span className={styles.label} aria-hidden="true">
                Width
              </span>
              <Segmented label="Line width" value={String(width)} options={WIDTHS} onValueChange={(next) => setWidth(next === '2' ? 2 : 1)} />
            </div>
          )}
        </div>
        <VisuallyHidden>
          <span role="status">{suggestionNote}</span>
        </VisuallyHidden>
      </div>
    </section>
  );
}
