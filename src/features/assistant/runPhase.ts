import type { RunState } from './runReducer';

/** A turn that is still going: something on screen should be changing. */
export function isActive(phase: RunState['phase']): boolean {
  switch (phase) {
    case 'sending':
    case 'queued':
    case 'loading_model':
    case 'thinking':
    case 'writing':
      return true;
    case 'idle':
    case 'done':
    case 'stopped':
    case 'failed':
      return false;
    default: {
      const _exhaustive: never = phase;
      return _exhaustive;
    }
  }
}

/** A turn that has finished one way or another. */
export function isEnded(phase: RunState['phase']): boolean {
  switch (phase) {
    case 'done':
    case 'stopped':
    case 'failed':
      return true;
    case 'idle':
    case 'sending':
    case 'queued':
    case 'loading_model':
    case 'thinking':
    case 'writing':
      return false;
    default: {
      const _exhaustive: never = phase;
      return _exhaustive;
    }
  }
}
