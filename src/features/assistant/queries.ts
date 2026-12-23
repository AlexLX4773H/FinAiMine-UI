import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { useServiceStatus } from '../../app/services/serviceStatus';
import { useChatSource } from '../../data/chat/ChatSourceContext';
import type { ChatContext, ChatSession, ChatSessionDetail } from '../../data/contract';
import { shouldRetry } from '../../data/queries';
import { abortChatRun } from './ChatRunProvider';

const CHAT_STATUS_STALE_MS = 30_000;
const CHAT_STATUS_OFFLINE_POLL_MS = 10_000;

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
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  return useInfiniteQuery({
    queryKey: ['chat', 'sessions'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => source.listSessions(pageParam),
    enabled: !aiUnavailable && !dataUnavailable,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    retry: shouldRetry,
  });
};

export const useChatSession = (id: string | undefined) => {
  const source = useChatSource();
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  return useQuery({
    queryKey: ['chat', 'session', id],
    queryFn: () => source.getSession(id as string),
    enabled: Boolean(id) && !aiUnavailable && !dataUnavailable,
    retry: shouldRetry,
  });
};

export function useCreateSession(): UseMutationResult<ChatSession, Error, ChatContext | null> {
  const source = useChatSource();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (context: ChatContext | null) => source.createSession(context),
    onSuccess: (session) => {
      client.setQueryData<ChatSessionDetail>(['chat', 'session', session.id], { session, messages: [] });
      void client.invalidateQueries({ queryKey: ['chat', 'sessions'] });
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
      void client.invalidateQueries({ queryKey: ['chat', 'sessions'] });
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
      void client.invalidateQueries({ queryKey: ['chat', 'sessions'] });
    },
  });
}
