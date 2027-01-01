import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { countryOf, pathFor, stripCountryPrefix, type CountryId } from '../../app/country/country';
import { useChatSource } from '../../data/chat/ChatSourceContext';
import type { ChatSource } from '../../data/chat/types';
import type {
  ChatContext,
  ChatMessage,
  ChatSession,
  ChatSessionDetail,
  ChatSessionsResponse,
} from '../../data/contract';
import { AccountChangedError, AuthError, BusyError, NotFoundError, UsAccessDeniedError } from '../../data/errors';
import {
  captureSession,
  getActiveUiAccountId,
  getActiveUiUser,
  onUsAccessLost,
  reportAccountChanged,
  reportSessionExpired,
  reportUsAccessDenied,
} from '../../data/session';
import { ANSWER_READY_OPEN, BUSY_FALLBACK, SEND_FAILED, answerReadyToast } from './copy';
import { savePendingDraft, type PendingChatDraft } from './pendingDraft';
import { initialRun, runReducer, type RunState } from './runReducer';
import { resetRequestedSuggestions } from './useSuggestions';

type AbortReason = 'stop' | 'delete' | 'pagehide' | 'us_access_lost';

interface StoredRun {
  state: RunState;
  market: CountryId;
  controller: AbortController;
  abortReason: AbortReason | null;
  abortedAt: number | null;
  userMessage: ChatMessage | null;
  sawFinal: boolean;
}

interface ChatRunApi {
  runs: Record<string, RunState>;
  runMarkets: Record<string, CountryId>;
  /** Resolves when the whole turn ends. The value says whether a run started: false after a 401, a 403, a busy answer or a failed create. */
  send: (sessionId: string | undefined, text: string, context: ChatContext | null) => Promise<boolean>;
  stop: (sessionId: string) => void;
}

interface InfiniteSessions {
  pages: ChatSessionsResponse[];
  pageParams: unknown[];
}

const ChatRunContext = createContext<ChatRunApi | null>(null);

/** Survives StrictMode remounts: AbortControllers must outlive a provider unmount. */
const runStore = new Map<string, StoredRun>();
const listeners = new Set<() => void>();
const pendingCacheWrites: Array<() => void> = [];
/** Questions asked that the server has not accepted yet, oldest first. */
const unsentQuestions = new Set<PendingChatDraft>();

let mountedProviders = 0;
let pageUnloading = false;
let runEpoch = 0;
let queryClientRef: QueryClient | null = null;
let pathnameRef = '/';
let navigateRef: ((to: string) => void) | null = null;

function notify(): void {
  for (const listener of listeners) listener();
}

function snapshotRuns(): { runs: Record<string, RunState>; runMarkets: Record<string, CountryId> } {
  const runs: Record<string, RunState> = {};
  const runMarkets: Record<string, CountryId> = {};
  for (const [id, run] of runStore) {
    runs[id] = run.state;
    runMarkets[id] = run.market;
  }
  return { runs, runMarkets };
}

function isActivePhase(phase: RunState['phase']): boolean {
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

function writeIfOwned(write: () => void): void {
  if (pageUnloading) return;
  if (mountedProviders > 0 && queryClientRef) {
    write();
    return;
  }
  pendingCacheWrites.push(write);
}

function flushPendingWrites(): void {
  if (pageUnloading || mountedProviders === 0 || !queryClientRef) return;
  const writes = pendingCacheWrites.splice(0, pendingCacheWrites.length);
  for (const write of writes) write();
}

const isSessionsListKey = (queryKey: readonly unknown[]) =>
  queryKey[1] === 'chat' && queryKey[2] === 'sessions';

function patchSessionTitle(client: QueryClient, sessionId: string, title: string): void {
  client.setQueryData<ChatSessionDetail>(['chat', 'session', sessionId], (prev) =>
    prev ? { ...prev, session: { ...prev.session, title } } : prev,
  );
  client.setQueriesData<InfiniteSessions>({ predicate: (q) => isSessionsListKey(q.queryKey) }, (prev) => {
    if (!prev) return prev;
    return {
      ...prev,
      pages: prev.pages.map((page) => ({
        ...page,
        sessions: page.sessions.map((session) => (session.id === sessionId ? { ...session, title } : session)),
      })),
    };
  });
}

function writeFinalMessages(
  client: QueryClient,
  source: ChatSource,
  sessionId: string,
  userMessage: ChatMessage | null,
  assistantMessage: ChatMessage | null,
): void {
  const apply = (prev: ChatSessionDetail): ChatSessionDetail => {
    const drop = new Set<string>();
    if (userMessage) drop.add(userMessage.id);
    if (assistantMessage) drop.add(assistantMessage.id);
    const kept = prev.messages.filter((message) => !drop.has(message.id));
    const next = [...kept];
    if (userMessage) next.push(userMessage);
    if (assistantMessage) next.push(assistantMessage);
    return {
      session: { ...prev.session, message_count: next.length },
      messages: next,
    };
  };

  const prev = client.getQueryData<ChatSessionDetail>(['chat', 'session', sessionId]);
  if (prev) {
    client.setQueryData<ChatSessionDetail>(['chat', 'session', sessionId], apply(prev));
  } else {
    const epoch = runEpoch;
    const current = captureSession(client, 'in');
    void source.getSession(sessionId).then((detail) => {
      if (epoch !== runEpoch) return;
      writeIfOwned(() => {
        if (epoch === runEpoch && current() && queryClientRef) {
          queryClientRef.setQueryData(['chat', 'session', sessionId], detail);
        }
      });
    });
  }
  void client.invalidateQueries({ predicate: (q) => isSessionsListKey(q.queryKey) });
}

function cachedSessionTitle(client: QueryClient | null, sessionId: string): string | null {
  if (!client) return null;
  const detail = client.getQueryData<ChatSessionDetail>(['chat', 'session', sessionId]);
  if (detail?.session.title) return detail.session.title;
  const lists = client.getQueriesData<InfiniteSessions>({ predicate: (q) => isSessionsListKey(q.queryKey) });
  for (const [, list] of lists) {
    if (!list) continue;
    for (const page of list.pages) {
      const match = page.sessions.find((session) => session.id === sessionId);
      if (match?.title) return match.title;
    }
  }
  return null;
}

function cachedSessionMarket(client: QueryClient, sessionId: string, fallback: CountryId): CountryId {
  const detail = client.getQueryData<ChatSessionDetail>(['chat', 'session', sessionId]);
  if (detail) return detail.session.market ?? 'in';
  const lists = client.getQueriesData<InfiniteSessions>({ predicate: (q) => isSessionsListKey(q.queryKey) });
  for (const [, list] of lists) {
    if (!list) continue;
    for (const page of list.pages) {
      const match = page.sessions.find((session) => session.id === sessionId);
      if (match) return match.market ?? 'in';
    }
  }
  return fallback;
}

/** Notices on screen that name a US chat. */
const usAnswerToasts = new Set<string | number>();

function showAnswerReady(sessionId: string, market: CountryId): void {
  if (stripCountryPrefix(pathnameRef) === `/assistant/${sessionId}`) return;
  const id = toast(answerReadyToast(cachedSessionTitle(queryClientRef, sessionId)), {
    action: {
      label: ANSWER_READY_OPEN,
      onClick: () => navigateRef?.(pathFor(market, `/assistant/${sessionId}`)),
    },
  });
  if (market === 'us') usAnswerToasts.add(id);
}

/** Goes to a new chat when the deleted one is the one at the current address, wherever in the page it was deleted. */
export function leaveDeletedChat(sessionId: string): void {
  if (stripCountryPrefix(pathnameRef).replace(/\/+$/, '') !== `/assistant/${sessionId}`) return;
  navigateRef?.(pathFor(countryOf(pathnameRef), '/assistant'));
}

/** Abort a chat's in-flight turn. Used by Stop, delete, US access loss, and pagehide. */
export function abortChatRun(sessionId: string, reason: AbortReason = 'delete'): void {
  const run = runStore.get(sessionId);
  if (!run) return;
  run.abortReason = reason;
  if (run.abortedAt === null) run.abortedAt = Date.now();
  if (!run.controller.signal.aborted) run.controller.abort();
  // A deleted or access-revoked chat has nothing left to show, so its entry goes too (the Sidebar's WORKING would otherwise linger).
  if (reason === 'delete' || reason === 'us_access_lost') {
    runStore.delete(sessionId);
    notify();
  }
}

/** US runs, and finished Indian answers that used US data: those are drawn from the saved chat again, as the server now sends it. */
function dropRunsWithUsData(): void {
  const ids: string[] = [];
  for (const [id, run] of runStore) {
    if (run.market === 'us' || run.state.final?.cross_country === true) ids.push(id);
  }
  for (const id of ids) abortChatRun(id, 'us_access_lost');
  for (const id of usAnswerToasts) toast.dismiss(id);
  usAnswerToasts.clear();
}

function abortAllRuns(reason: AbortReason): void {
  for (const id of runStore.keys()) abortChatRun(id, reason);
}

/** The session ended before the server took a question: keep it for after sign-in. Call before `resetChatRuns`. */
export function saveUnsentQuestion(owner: string, accountId: string | undefined): void {
  // There is room for one, and each save replaces the last: the newest stays.
  for (const question of unsentQuestions) savePendingDraft(question, owner, accountId);
}

/** Drop every in-tab run and bump the epoch so late responses cannot enter a new user's cache. */
export function resetChatRuns(): void {
  runEpoch += 1;
  abortAllRuns('pagehide');
  runStore.clear();
  unsentQuestions.clear();
  pendingCacheWrites.length = 0;
  pageUnloading = false;
  resetRequestedSuggestions();
  notify();
}

/**
 * The outcomes shared by creating a chat and sending a turn: a 401 reports the expired session,
 * a 412 reports an account switch in another tab, and a busy answer shows the server's words.
 * Returns false for anything else, which the caller words itself.
 */
function handleAuthOrBusy(
  error: unknown,
  client: QueryClient | null,
  draft: PendingChatDraft,
  owner?: string | null,
): boolean {
  if (error instanceof AccountChangedError) {
    if (client) reportAccountChanged(client);
    return true;
  }
  if (error instanceof UsAccessDeniedError) {
    if (client) reportUsAccessDenied(client);
    return true;
  }
  if (error instanceof AuthError) {
    savePendingDraft(draft, owner ?? getActiveUiUser(), getActiveUiAccountId());
    if (client) reportSessionExpired(client);
    return true;
  }
  if (error instanceof BusyError) {
    toast.error(error.detail || BUSY_FALLBACK);
    return true;
  }
  return false;
}

function invalidateSessionQueries(sessionId: string, run: StoredRun): void {
  if (run.abortReason === 'pagehide' || run.abortReason === 'delete' || run.abortReason === 'us_access_lost') return;
  writeIfOwned(() => {
    if (!queryClientRef) return;
    void queryClientRef.invalidateQueries({ queryKey: ['chat', 'session', sessionId] });
    void queryClientRef.invalidateQueries({ predicate: (q) => isSessionsListKey(q.queryKey) });
  });
}

async function consumeTurn(
  source: ChatSource,
  sessionId: string,
  text: string,
  context: ChatContext | null,
  run: StoredRun,
  epoch: number,
  owner: string | null,
  draft: PendingChatDraft,
): Promise<boolean> {
  const client = queryClientRef;
  let sawEvent = false;
  try {
    for await (const event of source.send(sessionId, text, context, run.controller.signal)) {
      const current = runStore.get(sessionId);
      if (!current || current.controller !== run.controller) return true;
      sawEvent = true;
      unsentQuestions.delete(draft);

      const nextState = runReducer(current.state, { type: 'event', event, at: Date.now() });
      current.state = nextState;
      if (event.event === 'accepted') current.userMessage = event.data.user_message;
      if (event.event === 'done' || event.event === 'error') current.sawFinal = true;
      runStore.set(sessionId, current);
      notify();

      if (event.event === 'title') {
        const title = event.data.title;
        writeIfOwned(() => {
          if (queryClientRef) patchSessionTitle(queryClientRef, sessionId, title);
        });
      }

      if (event.event === 'done' || event.event === 'error') {
        const assistant = event.event === 'done' ? event.data.message : event.data.partial;
        const user = current.userMessage;
        const skipWrite =
          current.abortReason === 'pagehide' ||
          current.abortReason === 'delete' ||
          current.abortReason === 'us_access_lost';
        if (!skipWrite) {
          writeIfOwned(() => {
            if (!queryClientRef) return;
            writeFinalMessages(queryClientRef, source, sessionId, user, assistant);
            void queryClientRef.invalidateQueries({ queryKey: ['chat', 'status'] });
          });
        }
        if (event.event === 'done' && !skipWrite && current.abortReason !== 'stop') {
          showAnswerReady(sessionId, current.market);
        }
      }
    }

    const finished = runStore.get(sessionId);
    if (!finished || finished.controller !== run.controller) return true;
    if (finished.sawFinal) return true;

    if (finished.controller.signal.aborted) {
      finished.state = runReducer(finished.state, { type: 'stopped', at: finished.abortedAt ?? Date.now() });
      runStore.set(sessionId, finished);
      notify();
      invalidateSessionQueries(sessionId, finished);
      return true;
    }

    finished.state = runReducer(finished.state, { type: 'ended_without_final' });
    runStore.set(sessionId, finished);
    notify();
    invalidateSessionQueries(sessionId, finished);
    return true;
  } catch (error) {
    const current = runStore.get(sessionId);
    if (!current || current.controller !== run.controller) return true;

    // Refused before the first event: nothing was asked, so the turn never started.
    if (
      error instanceof AuthError ||
      error instanceof AccountChangedError ||
      error instanceof UsAccessDeniedError ||
      error instanceof BusyError
    ) {
      runStore.delete(sessionId);
      notify();
      if (epoch !== runEpoch) return true;
      handleAuthOrBusy(error, client, draft, owner);
      return false;
    }

    if (current.controller.signal.aborted) {
      current.state = runReducer(current.state, { type: 'stopped', at: current.abortedAt ?? Date.now() });
      runStore.set(sessionId, current);
      notify();
      invalidateSessionQueries(sessionId, current);
      return true;
    }

    // Without access the server says a US chat doesn't exist: find out which it is.
    if (error instanceof NotFoundError && current.market === 'us' && client) reportUsAccessDenied(client);

    const message = error instanceof Error && error.message ? error.message : SEND_FAILED;
    current.state = {
      ...current.state,
      phase: 'failed',
      error: { code: 'internal', message },
    };
    runStore.set(sessionId, current);
    notify();
    if (sawEvent) invalidateSessionQueries(sessionId, current);
    return true;
  } finally {
    unsentQuestions.delete(draft);
  }
}

export function ChatRunProvider({ children }: { children: ReactNode }): JSX.Element {
  const source = useChatSource();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [snapshot, setSnapshot] = useState(snapshotRuns);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const entryRef = useRef(location.key);
  entryRef.current = location.key;
  const currentPathRef = useRef(location.pathname);
  currentPathRef.current = location.pathname;

  useEffect(() => {
    mountedProviders += 1;
    pageUnloading = false;
    queryClientRef = queryClient;
    navigateRef = (to) => {
      void navigate(to);
    };
    const sync = () => setSnapshot(snapshotRuns());
    listeners.add(sync);
    sync();
    flushPendingWrites();
    const stopUsLost = onUsAccessLost(dropRunsWithUsData);

    const onPageHide = (event: PageTransitionEvent) => {
      runEpoch += 1;
      if (event.persisted) {
        // A cached page may return to this account. Preserve Indian streams and their drafts.
        dropRunsWithUsData();
        return;
      }
      unsentQuestions.clear();
      pageUnloading = true;
      pendingCacheWrites.length = 0;
      abortAllRuns('pagehide');
      runStore.clear();
      notify();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) pageUnloading = false;
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);

    return () => {
      stopUsLost();
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      listeners.delete(sync);
      mountedProviders -= 1;
      // Do not abort: StrictMode remounts, and route changes leave this provider mounted.
    };
  }, [navigate, queryClient]);

  useEffect(() => {
    pathnameRef = location.pathname;
  }, [location.pathname]);

  const send = useCallback(
    async (sessionId: string | undefined, text: string, context: ChatContext | null): Promise<boolean> => {
      const epoch = runEpoch;
      const owner = getActiveUiUser() ?? queryClient.getQueryData<{ username?: string }>(['me'])?.username ?? null;
      let id = sessionId;
      let market: CountryId;
      const activeCountry = countryOf(currentPathRef.current);
      const entry = entryRef.current;
      const current = captureSession(queryClient, activeCountry);
      if (!current()) return false;
      if (!id) {
        let session: ChatSession;
        const draft: PendingChatDraft = {
          sessionId: null,
          text,
          context,
          ...(activeCountry === 'us' ? { market: 'us' } : {}),
        };
        unsentQuestions.add(draft);
        try {
          session =
            activeCountry === 'us'
              ? await sourceRef.current.createSession(context, 'us')
              : await sourceRef.current.createSession(context);
        } catch (error) {
          if (epoch !== runEpoch || !current()) return false;
          // No run exists yet, so there is nothing to mark failed: say it, and let send() resolve.
          if (!handleAuthOrBusy(error, queryClient, draft, owner)) toast.error(SEND_FAILED);
          return false;
        } finally {
          unsentQuestions.delete(draft);
        }
        if (epoch !== runEpoch || !current()) return false;
        market = session.market ?? 'in';
        queryClient.setQueryData<ChatSessionDetail>(['chat', 'session', session.id], {
          session,
          messages: [],
        });
        void queryClient.invalidateQueries({ queryKey: [market, 'chat', 'sessions'] });
        const fromAssistantIndex = stripCountryPrefix(currentPathRef.current).replace(/\/+$/, '') === '/assistant';
        const chatPath = pathFor(market, `/assistant/${session.id}`);
        // A later navigation wins, even when it lands in the same country.
        if (entryRef.current === entry) {
          if (fromAssistantIndex) void navigate(chatPath, { replace: true, state: { keepFocus: true } });
          else void navigate(chatPath);
        }
        id = session.id;
      } else {
        market = cachedSessionMarket(queryClient, id, activeCountry);
      }

      const existing = runStore.get(id);
      if (existing && isActivePhase(existing.state.phase)) return false;

      const controller = new AbortController();
      const stored: StoredRun = {
        state: runReducer(initialRun, { type: 'send', at: Date.now() }),
        market,
        controller,
        abortReason: null,
        abortedAt: null,
        userMessage: null,
        sawFinal: false,
      };
      runStore.delete(id);
      runStore.set(id, stored);
      notify();
      const draft: PendingChatDraft = { sessionId: id, text, context, ...(market === 'us' ? { market: 'us' } : {}) };
      unsentQuestions.add(draft);
      return consumeTurn(sourceRef.current, id, text, context, stored, epoch, owner, draft);
    },
    [navigate, queryClient],
  );

  const stop = useCallback((sessionId: string) => {
    abortChatRun(sessionId, 'stop');
  }, []);

  const api = useMemo<ChatRunApi>(
    () => ({ runs: snapshot.runs, runMarkets: snapshot.runMarkets, send, stop }),
    [snapshot, send, stop],
  );

  return <ChatRunContext.Provider value={api}>{children}</ChatRunContext.Provider>;
}

export function useChatRunApi(): ChatRunApi {
  const api = useContext(ChatRunContext);
  if (!api) throw new Error('useChatRun needs a ChatRunProvider above it');
  return api;
}

export function useActiveRuns(): {
  sessionId: string;
  market: CountryId;
  phase: RunState['phase'];
  startedAt: number | null;
}[] {
  const { runs, runMarkets } = useChatRunApi();
  return useMemo(
    () =>
      Object.entries(runs)
        .filter(([, state]) => isActivePhase(state.phase))
        .map(([sessionId, state]) => ({
          sessionId,
          market: runMarkets[sessionId] ?? 'in',
          phase: state.phase,
          startedAt: state.startedAt,
        })),
    [runs, runMarkets],
  );
}
