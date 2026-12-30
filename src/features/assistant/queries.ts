import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { useCountry } from '../../app/country/CountryContext';
import { useServiceStatus } from '../../app/services/serviceStatus';
import { useChatSource } from '../../data/chat/ChatSourceContext';
import type { ChatContext, ChatSession, ChatSessionDetail } from '../../data/contract';
import { NotFoundError } from '../../data/errors';
import { shouldRetry, useMe } from '../../data/queries';
import { canSeeUs, reportUsAccessDenied } from '../../data/session';
import { abortChatRun } from './ChatRunProvider';

const CHAT_STATUS_STALE_MS = 30_000;
const CHAT_STATUS_OFFLINE_POLL_MS = 10_000;

const isSessionsListKey = (queryKey: readonly unknown[]) =>
  queryKey[1] === 'chat' && queryKey[2] === 'sessions';

export const useChatStatus = () => {
  const source = useChatSource();
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  const enabled = !aiUnavailable && !dataUnavailable;
  return useQuery({
    queryKey: ['chat', 'status'],
    queryFn: () => source.status(),
    enabled,
    staleTime: CHAT_STATUS_STALE_MS,
    refetchInterval: (query) => (enabled && query.state.data?.available === false ? CHAT_STATUS_OFFLINE_POLL_MS : false),
    refetchOnWindowFocus: enabled,
    retry: shouldRetry,
  });
};

export const useChatSessions = () => {
  const source = useChatSource();
  const country = useCountry();
  const me = useMe().data;
  const allowed = country.id !== 'us' || canSeeUs(me);
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  return useInfiniteQuery({
    queryKey: [country.id, 'chat', 'sessions'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      country.id === 'us' ? source.listSessions(pageParam, 'us') : source.listSessions(pageParam),
    enabled: allowed && !aiUnavailable && !dataUnavailable,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    retry: shouldRetry,
  });
};

export const useChatSession = (id: string | undefined) => {
  const client = useQueryClient();
  const source = useChatSource();
  const country = useCountry();
  const me = useMe().data;
  const allowed = country.id !== 'us' || canSeeUs(me);
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  return useQuery({
    queryKey: ['chat', 'session', id],
    queryFn: async () => {
      try {
        return await source.getSession(id as string);
      } catch (error) {
        // Without access the server says a US chat doesn't exist: find out which it is.
        if (country.id === 'us' && error instanceof NotFoundError) reportUsAccessDenied(client);
        throw error;
      }
    },
    enabled: Boolean(id) && allowed && !aiUnavailable && !dataUnavailable,
    retry: shouldRetry,
  });
};

export function useCreateSession(): UseMutationResult<ChatSession, Error, ChatContext | null> {
  const source = useChatSource();
  const country = useCountry();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (context: ChatContext | null) =>
      country.id === 'us' ? source.createSession(context, 'us') : source.createSession(context),
    onSuccess: (session) => {
      client.setQueryData<ChatSessionDetail>(['chat', 'session', session.id], { session, messages: [] });
      void client.invalidateQueries({ queryKey: [country.id, 'chat', 'sessions'] });
    },
  });
}

export function useRenameSession(): UseMutationResult<ChatSession, Error, { id: string; title: string }> {
  const source = useChatSource();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => source.renameSession(id, title),
    onSuccess: (session) => {
      client.setQueryData<ChatSessionDetail>(['chat', 'session', session.id], (prev) =>
        prev ? { ...prev, session } : prev,
      );
      void client.invalidateQueries({ predicate: (q) => isSessionsListKey(q.queryKey) });
    },
  });
}

export function useDeleteSession(): UseMutationResult<void, Error, string> {
  const source = useChatSource();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      abortChatRun(id);
      await source.deleteSession(id);
    },
    onSuccess: (_void, id) => {
      client.removeQueries({ queryKey: ['chat', 'session', id] });
      void client.invalidateQueries({ predicate: (q) => isSessionsListKey(q.queryKey) });
    },
  });
}
