import type { ChatEvent, ChatMessage, ChatStep } from '../../data/contract';
import { CUT_OFF_MESSAGE } from './copy';

export interface RunState {
  phase: 'idle' | 'sending' | 'queued' | 'loading_model' | 'thinking' | 'writing' | 'done' | 'stopped' | 'failed';
  ahead: number | null;
  steps: ChatStep[];
  /** When each step first arrived, by step id: the clock of a running tool, kept here so it survives leaving the page. */
  stepStartedAt: Record<string, number>;
  phases: { phase: 'queued' | 'loading_model' | 'thinking' | 'writing'; at: number; afterStep: number }[];
  text: string;
  reasoning: string;
  userMessage: ChatMessage | null;
  assistantId: string | null;
  final: ChatMessage | null;
  elapsedMs: number | null;
  error: { code: string; message: string } | null;
  startedAt: number | null;
  phaseStartedAt: number | null;
}

export type RunAction =
  | { type: 'send'; at: number }
  | { type: 'event'; event: ChatEvent; at: number }
  | { type: 'stopped'; at: number }
  | { type: 'ended_without_final' }
  | { type: 'reset' };

export const initialRun: RunState = {
  phase: 'idle',
  ahead: null,
  steps: [],
  stepStartedAt: {},
  phases: [],
  text: '',
  reasoning: '',
  userMessage: null,
  assistantId: null,
  final: null,
  elapsedMs: null,
  error: null,
  startedAt: null,
  phaseStartedAt: null,
};

function isTerminal(phase: RunState['phase']): boolean {
  return phase === 'idle' || phase === 'done' || phase === 'stopped' || phase === 'failed';
}

function applyEvent(state: RunState, event: ChatEvent, at: number): RunState {
  switch (event.event) {
    case 'accepted':
      return {
        ...state,
        userMessage: event.data.user_message,
        assistantId: event.data.assistant_message_id,
      };
    case 'status': {
      const phase = event.data.phase;
      const ahead = event.data.phase === 'queued' ? event.data.ahead : null;
      return {
        ...state,
        phase,
        ahead,
        phaseStartedAt: at,
        phases: [...state.phases, { phase, at, afterStep: state.steps.length }],
      };
    }
    case 'step': {
      const incoming = event.data;
      const index = state.steps.findIndex((step) => step.id === incoming.id);
      const steps =
        index === -1
          ? [...state.steps, incoming]
          : state.steps.map((step, i) => (i === index ? incoming : step));
      return {
        ...state,
        steps,
        stepStartedAt: index === -1 ? { ...state.stepStartedAt, [incoming.id]: at } : state.stepStartedAt,
      };
    }
    case 'reasoning':
      return { ...state, reasoning: state.reasoning + event.data.text };
    case 'token': {
      const writing = state.phase !== 'writing';
      return {
        ...state,
        text: state.text + event.data.text,
        phase: 'writing',
        phaseStartedAt: writing ? at : state.phaseStartedAt,
      };
    }
    case 'rewrite':
      return { ...state, text: event.data.text };
    case 'title':
      return state;
    case 'done': {
      const message = event.data.message;
      const stopped = message.status === 'stopped';
      return {
        ...state,
        phase: stopped ? 'stopped' : 'done',
        final: message,
        elapsedMs: message.elapsed_ms,
        text: message.text,
        steps: message.steps.length > 0 ? message.steps : state.steps,
        phaseStartedAt: at,
      };
    }
    case 'error': {
      const partial = event.data.partial;
      return {
        ...state,
        phase: 'failed',
        final: partial,
        elapsedMs: partial?.elapsed_ms ?? null,
        text: partial?.text ?? state.text,
        steps: partial && partial.steps.length > 0 ? partial.steps : state.steps,
        error: { code: event.data.code, message: event.data.message },
        phaseStartedAt: at,
      };
    }
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
}

export function runReducer(state: RunState, action: RunAction): RunState {
  switch (action.type) {
    case 'send':
      return {
        ...initialRun,
        phase: 'sending',
        startedAt: action.at,
        phaseStartedAt: action.at,
      };
    case 'event':
      return applyEvent(state, action.event, action.at);
    case 'stopped':
      if (isTerminal(state.phase)) return state;
      return {
        ...state,
        phase: 'stopped',
        phaseStartedAt: action.at,
        elapsedMs: state.startedAt === null ? null : Math.max(0, action.at - state.startedAt),
      };
    case 'ended_without_final':
      if (isTerminal(state.phase)) return state;
      return {
        ...state,
        phase: 'failed',
        error: { code: 'cut_off', message: CUT_OFF_MESSAGE },
      };
    case 'reset':
      return initialRun;
    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}
