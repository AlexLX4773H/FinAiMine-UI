import * as Popover from '@radix-ui/react-popover';
import { Eye, EyeOff, Settings, X } from 'lucide-react';
import { useMemo, type CSSProperties } from 'react';
import type { Country } from '../../app/country/country';
import { useCountry } from '../../app/country/CountryContext';
import { Tip } from '../../app/layout/Tip';
import { Missing } from '../../components/Missing';
import { SpikeMark } from '../../components/SpikeMark';
import type { StockScoresResponse } from '../../data/contract';
import { fullDate } from '../../lib/format';
import type { IndicatorConfig } from '../../lib/prefs/schema';
import { compile } from '../formula/compile';
import { usesSeries } from '../formula/parse';
import { Explain } from '../glossary/Explain';
import { MAGIC_EXCLUDED, MAGIC_UNRANKED, NO_ANNUAL_FIGURES, PIOTROSKI_UNSCORED } from '../glossary/scoreNotes';
import type { IndicatorReadouts, IndicatorValue } from './engine';
import { IndicatorSettings } from './IndicatorSettings';
import { FORMULA_PREVIEW_ID, indicatorTitle, isFormulaKind, lineColors, specFor, type CatalogEntry } from './indicators/catalog';
import {
  DELIVERY_INDICATOR_KINDS,
  figureReadouts,
  goldenCrossLine,
  indicatorDisplayLabel,
  magicFormulaParts,
  piotroskiParts,
  spikeLine,
} from './indicators/readout';
import styles from './Legend.module.css';
import type { LayoutAction } from './layoutReducer';

export interface ScoresLegendState {
  data: StockScoresResponse | null;
  loading: boolean;
  error: boolean;
}

interface PaneLegendProps {
  indicators: IndicatorConfig[];
  readouts: IndicatorReadouts;
  /** How many bars are on the chart, all of the history: an indicator that needs more has no value yet. */
  bars: number;
  /** The date a rebased line (vs Nifty) starts from: the first bar of the chosen range that has both closes. */
  rebasedAt: string | null;
  /** Score series state for Piotroski F-score and Magic Formula legend messages. */
  scores?: ScoresLegendState;
  /** Where tooltips and settings are drawn: the workspace root, so they show in fullscreen. */
  container: HTMLElement | null;
  dispatch: (action: LayoutAction, mergeKey?: string) => void;
  /** Where the pane starts, in pixels from the top of the chart; `null` until the chart has laid its panes out. */
  top: number | null;
}

const NO_VALUE = 'Not available for this session';

function scoreEmptyMessage(kind: string, scores?: ScoresLegendState): string | null {
  if (kind !== 'piotroski' && kind !== 'magic_formula') return null;
  if (scores?.loading) return 'Loading scores…';
  if (scores?.error) return "Couldn't load scores";
  const data = scores?.data ?? null;
  if (kind === 'piotroski') {
    if (!data || data.piotroski.length === 0) return NO_ANNUAL_FIGURES;
    if (data.piotroski.every((y) => y.score === null)) return PIOTROSKI_UNSCORED;
    return null;
  }
  // A stock that was ranked before keeps its past ranks readable, whatever keeps it out today.
  if (data && data.magic.points.length > 0) return null;
  if (data?.magic.reason === 'sector') return MAGIC_EXCLUDED;
  return data && data.piotroski.length > 0 ? MAGIC_UNRANKED : NO_ANNUAL_FIGURES;
}

function sameParams(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function Values({
  config,
  spec,
  values,
  bars,
  container,
  country,
}: {
  config: IndicatorConfig;
  spec: CatalogEntry;
  values: IndicatorValue[];
  bars: number;
  container: HTMLElement | null;
  country: Country;
}) {
  if (config.kind === 'delivery_spikes') {
    const text = spikeLine(values);
    if (text === null) return null;
    return (
      <span className={styles.spike}>
        <SpikeMark label={false} />
        <span>{text}</span>
      </span>
    );
  }
  if (config.kind === 'piotroski') {
    const parts = piotroskiParts(values);
    if (parts === null) return <Missing reason={NO_VALUE} focusable={false} container={container} />;
    return (
      <span>
        {parts.score}
        <span className={styles.wideOnly}> · {parts.year}</span>
      </span>
    );
  }
  if (config.kind === 'magic_formula') {
    const parts = magicFormulaParts(values, country);
    if (parts === null) return <Missing reason={NO_VALUE} focusable={false} container={container} />;
    return (
      <span>
        {parts.rank}
        <span className={styles.wideOnly}> · {parts.figures}</span>
      </span>
    );
  }
  const figures = figureReadouts(config, spec, values, bars, country);
  const lines = figures.filter((f) => f.type === 'line');
  const colors = spec.source === 'builtin' || config.kind === 'golden_cross' ? lineColors(config.color, lines.length) : [];
  const crossText = config.kind === 'golden_cross' ? goldenCrossLine(values) : null;
  return (
    <>
      {figures.map((f) => {
        // A formula has one figure, in the colour it was given: bars and a line alike.
        const dot = isFormulaKind(config.kind) ? (config.color ?? undefined) : f.type === 'line' ? colors[lines.indexOf(f)] : undefined;
        return (
          <span key={f.key} className={styles.value}>
            {dot !== undefined && <span className={styles.dot} style={{ background: dot }} aria-hidden="true" />}
            {f.label !== null && <span className={styles.figureLabel}>{f.label}</span>}
            {f.needs !== null ? (
              <span className={styles.warm}>needs {f.needs} sessions</span>
            ) : f.text === null ? (
              <Missing reason={NO_VALUE} focusable={false} container={container} />
            ) : (
              f.text
            )}
          </span>
        );
      })}
      {crossText !== null && <span className={styles.warm}>{crossText}</span>}
    </>
  );
}

interface RowProps extends Pick<PaneLegendProps, 'readouts' | 'bars' | 'rebasedAt' | 'scores' | 'container' | 'dispatch'> {
  config: IndicatorConfig;
}

/** Why a formula cannot be drawn, or `null` when it can (and for anything that is not a formula). */
function formulaProblem(kind: string, expr: string | undefined, country: Country): string | null {
  if (!isFormulaKind(kind)) return null;
  const compiled = compile(expr ?? '', country);
  if (!compiled.ok) return compiled.error.message;
  if (!country.hasDelivery && usesSeries(expr ?? '', 'delivery_pct')) {
    return "This figure isn't available for US stocks.";
  }
  return null;
}

function LegendRow({ config, readouts, bars, rebasedAt, scores, container, dispatch }: RowProps) {
  const country = useCountry();
  const spec = specFor(config);
  // A formula that no longer compiles (an old save, an edit) says so here and draws nothing. Checked only when it changes.
  const expr = config.formula?.expr;
  const broken = useMemo(() => formulaProblem(config.kind, expr, country), [config.kind, expr, country]);
  if (!spec) return null;
  if (!country.hasDelivery && DELIVERY_INDICATOR_KINDS.has(config.kind)) return null;
  // The formula being written: named and valued like the others, marked as a preview, and with nothing to hide, set or remove.
  const preview = config.id === FORMULA_PREVIEW_ID;
  const displayLabel = indicatorDisplayLabel(spec, country);
  const title = indicatorTitle(displayLabel, config.params);
  const needs = spec.warmup(config.params);
  const waiting = bars < needs;
  const values = readouts[config.id] ?? [];
  const scoreNote = scoreEmptyMessage(config.kind, scores);
  const name = spec.term && sameParams(config.params, spec.defaults) ? <Explain term={spec.term} container={container}>{displayLabel}</Explain> : displayLabel;

  return (
    <div className={styles.row} role="group" aria-label={preview ? `${title} (preview)` : title} data-preview={preview ? 'true' : undefined} data-hidden={config.visible ? undefined : 'true'}>
      {isFormulaKind(config.kind) ? (
        <span className={`${styles.name} ${styles.clip}`} title={title}>
          {name}
        </span>
      ) : (
        <span className={styles.name}>{name}</span>
      )}
      {preview && <span className={styles.previewTag}>Preview</span>}
      {config.params.length > 0 && <span className={styles.params}>{config.params.join(', ')}</span>}
      {broken !== null ? (
        <span className={styles.broken} title={broken}>
          {broken}
        </span>
      ) : waiting ? (
        <span className={styles.warm}>needs {needs} sessions</span>
      ) : config.visible && scoreNote !== null ? (
        <span className={styles.warm}>{scoreNote}</span>
      ) : config.visible ? (
        <span className={styles.values}>
          <Values config={config} spec={spec} values={values} bars={bars} container={container} country={country} />
        </span>
      ) : null}
      {config.kind === 'vs_nifty' && rebasedAt !== null && config.visible && !waiting && (
        <span className={styles.warm}>Rebased to 100 at {fullDate(rebasedAt)}</span>
      )}
      {!preview && (
        <span className={styles.actions}>
          <Tip label={config.visible ? `Hide ${title}` : `Show ${title}`} side="bottom" container={container}>
            <button
              type="button"
              className={styles.button}
              aria-label={config.visible ? `Hide ${title}` : `Show ${title}`}
              onClick={() => dispatch({ type: 'updateIndicator', id: config.id, patch: { visible: !config.visible } })}
            >
              {config.visible ? <Eye size={14} strokeWidth={1.5} aria-hidden /> : <EyeOff size={14} strokeWidth={1.5} aria-hidden />}
            </button>
          </Tip>
          <Popover.Root>
            <Tip label={`Settings for ${title}`} side="bottom" container={container}>
              <Popover.Trigger className={styles.button} aria-label={`Settings for ${title}`}>
                <Settings size={14} strokeWidth={1.5} aria-hidden />
              </Popover.Trigger>
            </Tip>
            <Popover.Portal container={container}>
              <Popover.Content
                className={styles.popover}
                side="bottom"
                align="start"
                sideOffset={6}
                collisionPadding={8}
                aria-label={`Settings for ${title}`}
              >
                <IndicatorSettings config={config} spec={spec} dispatch={dispatch} />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          <Tip label={`Remove ${title}`} side="bottom" container={container}>
            <button
              type="button"
              className={styles.button}
              aria-label={`Remove ${title}`}
              onClick={() => dispatch({ type: 'removeIndicator', id: config.id })}
            >
              <X size={14} strokeWidth={1.5} aria-hidden />
            </button>
          </Tip>
        </span>
      )}
    </div>
  );
}

/** The legend of one pane: a row for each indicator in it, with its values at the crosshair. */
export function PaneLegend({ indicators, top, ...rest }: PaneLegendProps) {
  if (indicators.length === 0) return null;
  // Before the chart has laid out its panes there is no place to put the legend: it waits there unseen, rather than
  // showing at the top of the chart and then jumping down to its pane.
  const style: CSSProperties = { top: top ?? 0 };
  return (
    <div className={styles.legend} style={style} data-pane={indicators[0].pane} data-placed={top === null ? 'false' : undefined}>
      {indicators.map((config) => (
        <LegendRow key={config.id} config={config} {...rest} />
      ))}
    </div>
  );
}
