import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useCountry } from '../../app/country/CountryContext';
import { useServiceStatus } from '../../app/services/serviceStatus';
import { useChatSource } from '../../data/chat/ChatSourceContext';
import type { ChatContext, ChatSessionDetail, ChatStatus } from '../../data/contract';
import { NotFoundError } from '../../data/errors';
import { shouldRetry, useMe } from '../../data/queries';
import { canSeeUs, captureSession, reportUsAccessDenied } from '../../data/session';
import { abortChatRun, leaveDeletedChat } from './ChatRunProvider';

const CHAT_STATUS_STALE_MS = 30_000;
const CHAT_STATUS_OFFLINE_POLL_MS = 10_000;
const CHAT_STATUS_WATCH_POLL_MS = 60_000;
/** Ollama's machine is often switched off on purpose, so after this many offline answers in a row nothing asks by itself. */
const CHAT_STATUS_OFFLINE_TRIES = 5;

/** The model's state, and how many times in a row it has been offline. */
type WatchedChatStatus = ChatStatus & { offlineTries: number };

/** Whether an offline model is still being asked for automatically. */
export const isRetryingModel = (status: WatchedChatStatus | undefined) =>
  status?.available === false && status.offlineTries < CHAT_STATUS_OFFLINE_TRIES;

const isSessionsListKey = (queryKey: readonly unknown[]) =>
  queryKey[1] === 'chat' && queryKey[2] === 'sessions';

/**
 * The model's state. While the model is offline it is asked for again a few times, then only on Retry, on coming
 * back to the tab or on opening a page that shows it. With `watch`, it is also asked for every minute while available.
 */
export const useChatStatus = ({ watch = false }: { watch?: boolean } = {}) => {
  const source = useChatSource();
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  const enabled = !aiUnavailable && !dataUnavailable;
  return useQuery({
    queryKey: ['chat', 'status'],
    queryFn: async ({ client, queryKey }): Promise<WatchedChatStatus> => {
      const status = await source.status();
      const before = client.getQueryData<WatchedChatStatus>(queryKey)?.offlineTries ?? 0;
      return { ...status, offlineTries: status.available ? 0 : before + 1 };
    },
    enabled,
    staleTime: CHAT_STATUS_STALE_MS,
    refetchInterval: (query) => {
      if (!enabled) return false;
      const status = query.state.data;
      if (status?.available === false) return isRetryingModel(status) ? CHAT_STATUS_OFFLINE_POLL_MS : false;
      return watch ? CHAT_STATUS_WATCH_POLL_MS : false;
    },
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

export function useCreateSession() {
  const source = useChatSource();
  const country = useCountry();
  const client = useQueryClient();
  return useMutation({
    mutationKey: [country.id, 'chat', 'create'],
    onMutate: () => captureSession(client, country.id),
    mutationFn: (context: ChatContext | null) =>
      country.id === 'us' ? source.createSession(context, 'us') : source.createSession(context),
    onSuccess: (session, _, current) => {
      if (!current()) return;
      client.setQueryData<ChatSessionDetail>(['chat', 'session', session.id], { session, messages: [] });
      void client.invalidateQueries({ queryKey: [country.id, 'chat', 'sessions'] });
    },
  });
}

/** For a chat the server says doesn't exist: without access it says so of every US chat, so find out which it is. */
function useCheckUsAccess(): (error: Error) => void {
  const client = useQueryClient();
  const country = useCountry();
  return (error) => {
    if (country.id === 'us' && error instanceof NotFoundError) reportUsAccessDenied(client);
  };
}

export function useRenameSession() {
  const source = useChatSource();
  const client = useQueryClient();
  const checkUsAccess = useCheckUsAccess();
  const country = useCountry();
  return useMutation({
    mutationKey: [country.id, 'chat', 'rename'],
    onMutate: () => captureSession(client, country.id),
    mutationFn: ({ id, title }: { id: string; title: string }) => source.renameSession(id, title),
    onError: (error, _, current) => {
      if (current?.()) checkUsAccess(error);
    },
    onSuccess: (session, _, current) => {
      if (!current()) return;
      client.setQueryData<ChatSessionDetail>(['chat', 'session', session.id], (prev) =>
        prev ? { ...prev, session } : prev,
      );
      void client.invalidateQueries({ predicate: (q) => isSessionsListKey(q.queryKey) });
    },
  });
}

export function useDeleteSession() {
  const source = useChatSource();
  const client = useQueryClient();
  const checkUsAccess = useCheckUsAccess();
  const country = useCountry();
  return useMutation({
    mutationKey: [country.id, 'chat', 'delete'],
    onMutate: () => captureSession(client, country.id),
    mutationFn: async (id: string) => {
      abortChatRun(id);
      await source.deleteSession(id);
    },
    onError: (error, _, current) => {
      if (current?.()) checkUsAccess(error);
    },
    onSuccess: (_void, id, current) => {
      if (!current()) return;
      // Here and not in the row: its list may have been closed while the delete was under way.
      leaveDeletedChat(id);
      client.removeQueries({ queryKey: ['chat', 'session', id] });
      void client.invalidateQueries({ predicate: (q) => isSessionsListKey(q.queryKey) });
    },
  });
}
