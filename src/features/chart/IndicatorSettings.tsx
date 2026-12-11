import { Check } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import { Segmented } from '../../components/Segmented';
import { ToggleChip } from '../../components/ToggleChip';
import type { IndicatorConfig } from '../../lib/prefs/schema';
import styles from './IndicatorSettings.module.css';
import { SERIES_NAMES, indicatorTitle, paramError, type CatalogEntry } from './indicators/catalog';
import type { LayoutAction } from './layoutReducer';
import { seriesPalette } from './theme';

interface IndicatorSettingsProps {
  config: IndicatorConfig;
  spec: CatalogEntry;
  dispatch: (action: LayoutAction, mergeKey?: string) => void;
}

const WIDTHS = [
  { value: '1', label: '1', name: 'Line width 1' },
  { value: '2', label: '2', name: 'Line width 2' },
] as const;

/** A number as typed. Blank is not a number (it would read as 0). */
function parse(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

/**
 * The settings of one indicator. Every valid change applies at once, and the changes made while this is open to one
 * field are one step in the undo history.
 */
export function IndicatorSettings({ config, spec, dispatch }: IndicatorSettingsProps) {
  const titleId = useId();
  const session = useId();
  const palette = useMemo(() => seriesPalette(), []);
  const [drafts, setDrafts] = useState(() => config.params.map(String));
  const errors = drafts.map((text, i) => paramError(spec.bounds[i], parse(text)));
  const title = indicatorTitle(spec.label, config.params);

  // An undo made while this is open changes the parameters under the fields.
  useEffect(() => {
    setDrafts((current) => config.params.map((p, i) => (parse(current[i] ?? '') === p ? current[i] : String(p))));
  }, [config.params]);

  const setParam = (index: number, text: string) => {
    setDrafts((current) => current.map((d, i) => (i === index ? text : d)));
    const value = parse(text);
    if (paramError(spec.bounds[index], value) !== null) return;
    dispatch(
      { type: 'updateIndicator', id: config.id, patch: { params: config.params.map((p, i) => (i === index ? value : p)) } },
      `${config.id}:${session}:param${index}`,
    );
  };

  const patch = (change: LayoutAction) => dispatch(change);

  return (
    <div className={styles.settings} role="group" aria-labelledby={titleId}>
      <p id={titleId} className={styles.title}>
        {title} settings
      </p>

      {spec.defaults.length > 0 && (
        <div className={styles.fields}>
          {spec.defaults.map((_, i) => {
            const id = `${session}-p${i}`;
            const error = errors[i];
            return (
              <div key={spec.paramLabels[i]} className={styles.field}>
                <label htmlFor={id} className={styles.label}>
                  {spec.paramLabels[i]}
                </label>
                <input
                  id={id}
                  className={styles.input}
                  type="number"
                  inputMode={spec.bounds[i].integer ? 'numeric' : 'decimal'}
                  min={spec.bounds[i].min}
                  max={spec.bounds[i].max}
                  step={spec.bounds[i].integer ? 1 : 0.1}
                  value={drafts[i] ?? ''}
                  aria-invalid={error !== null}
                  aria-describedby={error === null ? undefined : `${id}-error`}
                  onChange={(event) => setParam(i, event.target.value)}
                />
                {error !== null && (
                  <p id={`${id}-error`} className={styles.error} role="alert">
                    {error}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {spec.colorable && (
        <div className={styles.group} role="radiogroup" aria-label="Colour">
          <span className={styles.label} aria-hidden="true">
            Colour
          </span>
          <div className={styles.swatches}>
            {palette.map((colour, i) => {
              const on = config.color?.toLowerCase() === colour.toLowerCase();
              return (
                <button
                  key={colour}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={SERIES_NAMES[i]}
                  className={styles.swatch}
                  style={{ background: colour }}
                  onClick={() => patch({ type: 'updateIndicator', id: config.id, patch: { color: colour } })}
                >
                  {on && <Check size={14} strokeWidth={2} aria-hidden />}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {spec.widthable && (
        <div className={styles.group}>
          <span className={styles.label} aria-hidden="true">
            Line width
          </span>
          <Segmented
            label="Line width"
            value={String(config.width)}
            options={WIDTHS}
            onValueChange={(next) => patch({ type: 'updateIndicator', id: config.id, patch: { width: next === '2' ? 2 : 1 } })}
          />
        </div>
      )}

      <ToggleChip
        pressed={config.visible}
        onPressedChange={(visible) => patch({ type: 'updateIndicator', id: config.id, patch: { visible } })}
      >
        Visible
      </ToggleChip>
    </div>
  );
}
