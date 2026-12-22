import type { ChatStep } from '../../data/contract';
import { shortDate } from '../../lib/format';
import {
  inLine,
  LOADING_MODEL,
  READING_YOUR_QUESTION,
  sourceTableLabel,
  WAITED_IN_LINE,
  WAITING_FOR_MODEL,
  WORKING_OUT_NEXT_STEP,
  WRITING_ANSWER,
} from './copy';
import { isActive } from './runPhase';
import type { RunState } from './runReducer';

export type RowState = 'running' | 'done' | 'failed';
type PhaseName = RunState['phases'][number]['phase'] | 'sending';

export interface StepRow {
  /** `data-step-id`: the tool call id, or `phase-<name>-<time>` for a phase row. */
  id: string;
  state: RowState;
  label: string;
  /** `source · 18 Dec`, for a finished tool step. */
  detail: string | null;
  /** Full table list when a finished tool step read more than one table. */
  title: string | null;
  /** Set on a phase row: the value of `data-phase`. */
  phase: PhaseName | null;
  /** The step is the current one when it is running; its clock starts here (epoch ms), if known. */
  since: number | null;
}

export interface StepRowsInput {
  steps: ChatStep[];
  phases: RunState['phases'];
  phase: RunState['phase'];
  ahead: number | null;
  /** When the question was sent: the first row ("Sending your question") starts here. Null for a saved answer. */
  startedAt: number | null;
  /** When the current phase began; stands in for a `writing` row that no `status` event announced. */
  phaseStartedAt?: number | null;
  /** When each tool step arrived, by step id (`RunState.stepStartedAt`). */
  stepStartedAt?: Readonly<Record<string, number>>;
}

type PhaseEntry = RunState['phases'][number];

/** A queue that moves is sent as several `queued` events: they are one row. */
function collapse(phases: PhaseEntry[]): PhaseEntry[] {
  const out: PhaseEntry[] = [];
  for (const entry of phases) {
    const last = out[out.length - 1];
    if (last && last.phase === 'queued' && entry.phase === 'queued' && last.afterStep === entry.afterStep) continue;
    out.push(entry);
  }
  return out;
}

function phaseLabel(phase: PhaseName, current: boolean, ahead: number | null, firstThinking: boolean): string {
  switch (phase) {
    case 'sending':
      return WAITING_FOR_MODEL;
    case 'queued':
      return current && ahead !== null ? inLine(ahead) : WAITED_IN_LINE;
    case 'loading_model':
      return LOADING_MODEL;
    case 'thinking':
      return firstThinking ? READING_YOUR_QUESTION : WORKING_OUT_NEXT_STEP;
    case 'writing':
      return WRITING_ANSWER;
    default: {
      const _exhaustive: never = phase;
      return _exhaustive;
    }
  }
}

function toolInfo(step: ChatStep): { detail: string | null; title: string | null } {
  if (step.state !== 'done' || !step.source) return { detail: null, title: null };
  const tables = step.source
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map(sourceTableLabel);
  if (tables.length === 0) return { detail: null, title: null };
  const summary = tables.length > 1 ? `${tables.length} tables` : tables[0];
  const detail = step.as_of ? `${summary} · ${shortDate(step.as_of)}` : summary;
  const title = tables.length > 1 ? tables.join(', ') : null;
  return { detail, title };
}

type Raw =
  | { kind: 'tool'; step: ChatStep }
  | { kind: 'phase'; phase: PhaseName; at: number | null; afterStep: number };

/** Phase rows and tool rows in the order they arrived, with each row's state worked out from the run's. */
export function buildRows(input: StepRowsInput): StepRow[] {
  const { steps, phase, ahead, startedAt, phaseStartedAt = null, stepStartedAt } = input;
  const entries = collapse(input.phases);
  const raw: Raw[] = [];

  // A queue reads "In line: N ahead" in place of "Sending your question".
  if (startedAt !== null && entries[0]?.phase !== 'queued') {
    raw.push({ kind: 'phase', phase: 'sending', at: startedAt, afterStep: 0 });
  }
  let cursor = 0;
  for (const entry of entries) {
    for (; cursor < entry.afterStep && cursor < steps.length; cursor += 1) raw.push({ kind: 'tool', step: steps[cursor] });
    raw.push({ kind: 'phase', phase: entry.phase, at: entry.at, afterStep: entry.afterStep });
  }
  for (; cursor < steps.length; cursor += 1) raw.push({ kind: 'tool', step: steps[cursor] });

  // Tokens can arrive without a `writing` status; the run is writing all the same.
  let lastPhase: Extract<Raw, { kind: 'phase' }> | undefined;
  for (const row of raw) if (row.kind === 'phase') lastPhase = row;
  if (phase === 'writing' && lastPhase?.phase !== 'writing') {
    raw.push({ kind: 'phase', phase: 'writing', at: phaseStartedAt, afterStep: steps.length });
  }

  const active = isActive(phase);
  const lastIndex = raw.length - 1;
  let sawTool = false;
  let sawThinking = false;

  return raw.map((row, index): StepRow => {
    if (row.kind === 'tool') {
      sawTool = true;
      const state: RowState = row.step.state === 'running' && !active ? 'failed' : row.step.state;
      const info = toolInfo(row.step);
      return {
        id: row.step.id,
        state,
        label: row.step.label,
        detail: info.detail,
        title: info.title,
        phase: null,
        since: state === 'running' ? (stepStartedAt?.[row.step.id] ?? null) : null,
      };
    }
    const current = index === lastIndex;
    let state: RowState = 'done';
    if (current && active) state = 'running';
    else if (current && phase === 'failed') state = 'failed';
    const firstThinking = row.phase === 'thinking' && !sawThinking && !sawTool;
    if (row.phase === 'thinking') sawThinking = true;
    return {
      id: `phase-${row.phase}-${row.at ?? 'x'}`,
      state,
      label: phaseLabel(row.phase, current && active, ahead, firstThinking),
      detail: null,
      title: null,
      phase: row.phase,
      since: state === 'running' ? row.at : null,
    };
  });
}

/** What a screen reader hears for the turn right now: the current row's words. */
export function currentRowLabel(input: StepRowsInput): string {
  const rows = buildRows(input);
  return rows[rows.length - 1]?.label ?? '';
}
