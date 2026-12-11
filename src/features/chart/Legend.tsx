import * as Popover from '@radix-ui/react-popover';
import { Eye, EyeOff, Settings, X } from 'lucide-react';
import { type CSSProperties } from 'react';
import { Tip } from '../../app/layout/Tip';
import { Missing } from '../../components/Missing';
import { SpikeMark } from '../../components/SpikeMark';
import { num, shares, signed } from '../../lib/format';
import type { IndicatorConfig } from '../../lib/prefs/schema';
import { Explain } from '../glossary/Explain';
import type { IndicatorReadouts, IndicatorValue } from './engine';
import { IndicatorSettings } from './IndicatorSettings';
import { catalogEntry, indicatorTitle, lineColors, type CatalogEntry } from './indicators/catalog';
import styles from './Legend.module.css';
import type { LayoutAction } from './layoutReducer';

interface PaneLegendProps {
  indicators: IndicatorConfig[];
  readouts: IndicatorReadouts;
  /** How many bars are on the chart: an indicator that needs more has no value yet. */
  bars: number;
  /** Where tooltips and settings are drawn: the workspace root, so they show in fullscreen. */
  container: HTMLElement | null;
  dispatch: (action: LayoutAction, mergeKey?: string) => void;
  /** Where the pane starts, in pixels from the top of the chart. */
  top: number;
}

const NO_VALUE = 'Not available for this session';
const KEY_OF_SPIKE = 'spike';

function sameParams(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** One figure for the legend, in the unit it is measured in. */
function formatFigure(kind: string, key: string, value: number): string {
  switch (kind) {
    case 'volume':
    case 'obv':
      return shares(value);
    case 'delivery_pct':
      return `${num(value, 1)}%`;
    case 'news_sentiment':
      return key === 'count' ? `${num(value, 0)} ${value === 1 ? 'article' : 'articles'}` : signed(value, 2);
    case 'vs_nifty':
      return num(value, 1);
    default:
      return num(value, 2);
  }
}

/** What a second figure on the same line is, so two numbers side by side are never a guess. */
function figureLabel(kind: string, key: string): string | null {
  if (key !== 'average') return null;
  return kind === 'delivery_pct' ? '20-day avg' : 'avg';
}

/** The tooltip for a delivery spike, in the words the design gives. */
export function spikeText(delivery: number, average: number | null): string {
  return average === null ? `Delivery ${num(delivery, 1)}%` : `Delivery ${num(delivery, 1)}% vs 20-day average ${num(average, 1)}%`;
}

function Values({ config, spec, values, container }: { config: IndicatorConfig; spec: CatalogEntry; values: IndicatorValue[]; container: HTMLElement | null }) {
  if (config.kind === 'delivery_spikes') {
    const get = (key: string) => values.find((v) => v.key === key)?.value ?? null;
    const delivery = get('delivery');
    // A spike is on this session when it has a marker; the tooltip's figures are only there then.
    if (get(KEY_OF_SPIKE) === null || delivery === null) return null;
    return (
      <span className={styles.spike}>
        <SpikeMark label={false} />
        <span>{spikeText(delivery, get('average'))}</span>
      </span>
    );
  }
  const lines = values.filter((v) => v.type === 'line');
  const colors = spec.source === 'builtin' ? lineColors(config.color, lines.length) : [];
  return (
    <>
      {values
        .filter((v) => v.type !== 'extra' || config.kind === 'news_sentiment')
        .map((v) => {
          const dot = v.type === 'line' ? colors[lines.indexOf(v)] : undefined;
          const label = spec.source === 'custom' ? figureLabel(config.kind, v.key) : null;
          return (
            <span key={v.key} className={styles.value}>
              {dot !== undefined && <span className={styles.dot} style={{ background: dot }} aria-hidden="true" />}
              {label !== null && <span className={styles.figureLabel}>{label}</span>}
              {v.value === null ? <Missing reason={NO_VALUE} focusable={false} container={container} /> : formatFigure(config.kind, v.key, v.value)}
            </span>
          );
        })}
    </>
  );
}

interface RowProps extends Pick<PaneLegendProps, 'readouts' | 'bars' | 'container' | 'dispatch'> {
  config: IndicatorConfig;
}

function LegendRow({ config, readouts, bars, container, dispatch }: RowProps) {
  const spec = catalogEntry(config.kind);
  if (!spec) return null;
  const title = indicatorTitle(spec.label, config.params);
  const needs = spec.warmup(config.params);
  const waiting = bars < needs;
  const values = readouts[config.id] ?? [];
  const name = spec.term && sameParams(config.params, spec.defaults) ? <Explain term={spec.term} container={container}>{spec.label}</Explain> : spec.label;

  return (
    <div className={styles.row} role="group" aria-label={title} data-hidden={config.visible ? undefined : 'true'}>
      <span className={styles.name}>{name}</span>
      {config.params.length > 0 && <span className={styles.params}>{config.params.join(', ')}</span>}
      {waiting ? (
        <span className={styles.warm}>needs {needs} sessions</span>
      ) : config.visible ? (
        <span className={styles.values}>
          <Values config={config} spec={spec} values={values} container={container} />
        </span>
      ) : null}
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
            <Popover.Content className={styles.popover} side="bottom" align="start" sideOffset={6} collisionPadding={8}>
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
    </div>
  );
}

/** The legend of one pane: a row for each indicator in it, with its values at the crosshair. */
export function PaneLegend({ indicators, top, ...rest }: PaneLegendProps) {
  if (indicators.length === 0) return null;
  const style: CSSProperties = { top };
  return (
    <div className={styles.legend} style={style} data-pane={indicators[0].pane}>
      {indicators.map((config) => (
        <LegendRow key={config.id} config={config} {...rest} />
      ))}
    </div>
  );
}
