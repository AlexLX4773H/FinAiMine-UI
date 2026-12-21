import { useCallback } from 'react';
import type { ChatContext } from '../../data/contract';
import { useChatRunApi } from './ChatRunProvider';
import { initialRun, type RunState } from './runReducer';

export function useChatRun(sessionId: string | undefined): {
  state: RunState;
  send(text: string, context: ChatContext | null): Promise<void>;
  stop(): void;
} {
  const api = useChatRunApi();
  const state = sessionId ? (api.runs[sessionId] ?? initialRun) : initialRun;

  const send = useCallback(
    (text: string, context: ChatContext | null) => api.send(sessionId, text, context),
    [api, sessionId],
  );

  const stop = useCallback(() => {
    if (sessionId) api.stop(sessionId);
  }, [api, sessionId]);

  return { state, send, stop };
}
