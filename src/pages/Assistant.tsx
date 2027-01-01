import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { pathFor, type CountryId } from '../app/country/country';
import { useCountry, useCountryPath } from '../app/country/CountryContext';
import { useBand } from '../app/layout/bands';
import { useDockSlot } from '../app/layout/DockContext';
import { useServiceStatus } from '../app/services/serviceStatus';
import { useMe } from '../data/queries';
import { canSeeUs } from '../data/session';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import { VisuallyHidden } from '../components/VisuallyHidden';
import type { ChatContext } from '../data/contract';
import { NotFoundError } from '../data/errors';
import { ChatsPanel } from '../features/assistant/ChatsPanel';
import { Composer, type RestoredDraft } from '../features/assistant/Composer';
import { ContextChips } from '../features/assistant/ContextChips';
import { Conversation, type AskedQuestion } from '../features/assistant/Conversation';
import { CHAT_NOT_FOUND, NEW_CHAT, PAGE_TITLE } from '../features/assistant/copy';
import { ModelNotice, type ModelState } from '../features/assistant/ModelNotice';
import { takePendingDraft } from '../features/assistant/pendingDraft';
import { PhoneChats } from '../features/assistant/PhoneChats';
import { useChatSession, useChatStatus } from '../features/assistant/queries';
import { initialRun } from '../features/assistant/runReducer';
import { isActive } from '../features/assistant/runPhase';
import { StartingPrompts } from '../features/assistant/StartingPrompts';
import { useAnnouncement } from '../features/assistant/useAnnouncement';
import { useChatRunApi } from '../features/assistant/ChatRunProvider';
import { useChatRun } from '../features/assistant/useChatRun';
import { useSuggestions } from '../features/assistant/useSuggestions';
import styles from './Assistant.module.css';

/** Ticker symbols run to letters, digits and a few marks (M&M, BAJAJ-AUTO, BRK-B). Anything else in `?about=` is ignored. */
const SYMBOL = /^[A-Z0-9&_-]{1,20}$/;

/** The Chats tab, opened first on this page. One element for the page's life, so the dock is not re-registered on every streamed token. */
const DOCK_CHATS = { chats: <ChatsPanel />, defaultTab: 'chats' } as const;

function parseSymbol(raw: string | null): string | null {
  const symbol = raw?.trim().toUpperCase() ?? '';
  return SYMBOL.test(symbol) ? symbol : null;
}

interface Asked extends AskedQuestion {
  /** The chat it was asked in; undefined when it was asked on a new chat, which got its id from this question. */
  sessionId: string | undefined;
  /** The turn has ended, so the question is no longer waiting for the run to start. */
  settled: boolean;
}

export default function Assistant() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const me = useMe().data;
  const username = me?.username;
  const accountId = me?.account_id;
  useDockSlot(DOCK_CHATS);
  // A phone has no dock: its chats are a drawer the page opens.
  const country = useCountry();
  const countryPath = useCountryPath();
  const phone = useBand() === 'mobile';
  const [params] = useSearchParams();
  const aboutSymbol = parseSymbol(params.get('about'));
  const sessionQuery = useChatSession(sessionId);
  const status = useChatStatus();
  const { aiUnavailable, dataUnavailable } = useServiceStatus();
  const serviceUnavailable = aiUnavailable || dataUnavailable;
  const chat = useChatRun(sessionId);
  // Permission changes render before the gate's cache cleanup. Keep the composer and
  // ordinary Indian turns mounted, withholding only answers that used US data.
  const run = !canSeeUs(me) && chat.state.final?.cross_country ? initialRun : chat.state;
  const { runMarkets } = useChatRunApi();

  const session = sessionQuery.data?.session;
  const messages = sessionQuery.data?.messages;
  const runMarket = sessionId ? runMarkets[sessionId] : undefined;
  const sessionMarket: CountryId | null = session ? (session.market ?? 'in') : (runMarket ?? null);
  // An account with both countries can open either's chat at this address: nothing is asked before it is known which,
  // also when the chat could not be loaded (the page offers to try again).
  const countryUnknown = Boolean(sessionId) && sessionMarket === null && canSeeUs(me);
  const deniedUsSession = Boolean(sessionId && sessionMarket === 'us' && !canSeeUs(me));
  const wrongCountry = Boolean(sessionId && sessionMarket && sessionMarket !== country.id && !deniedUsSession);

  useEffect(() => {
    if (!sessionId || !sessionMarket || !wrongCountry) return;
    void navigate(pathFor(sessionMarket, `/assistant/${encodeURIComponent(sessionId)}`), { replace: true });
  }, [navigate, sessionId, sessionMarket, wrongCountry]);

  // The chip the reader chose. Untouched, the chat's own context stands: the `?about=` stock, or the one it started with.
  const [picked, setPicked] = useState<ChatContext | null | undefined>(undefined);
  const [restoredStock, setRestoredStock] = useState<string | null>(null);
  const pickKey = `${sessionId ?? 'new'}|${aboutSymbol ?? ''}`;
  const [pickedFor, setPickedFor] = useState(pickKey);
  if (pickedFor !== pickKey) {
    setPickedFor(pickKey);
    setPicked(undefined);
    setRestoredStock(null);
  }
  const sessionContext = session?.context ?? null;
  const context = useMemo<ChatContext | null>(() => {
    if (picked !== undefined) return picked;
    if (aboutSymbol) return { kind: 'stock', symbol: aboutSymbol };
    return sessionContext;
  }, [picked, aboutSymbol, sessionContext]);
  const stockSymbol =
    aboutSymbol ?? (sessionContext?.kind === 'stock' ? sessionContext.symbol : null) ?? restoredStock;

  const [asked, setAsked] = useState<Asked | null>(null);
  // Text handed back to the composer when a question could not be sent at all.
  const [restored, setRestored] = useState<RestoredDraft | null>(null);
  const restoreCount = useRef(0);

  // Restore a question and context saved right before a 401 session-expiry redirect, once for the matching chat, country and user.
  useEffect(() => {
    if (wrongCountry) return;
    const draft = takePendingDraft(sessionId, username, country.id, accountId);
    if (!draft) return;
    setPicked(draft.context);
    setRestoredStock(draft.context?.kind === 'stock' ? draft.context.symbol : null);
    restoreCount.current += 1;
    setRestored({ text: draft.text, nonce: restoreCount.current });
  }, [sessionId, username, accountId, country.id, wrongCountry]);

  // Handlers keep one identity across the many renders a stream causes, so what sits beside the conversation is not redrawn.
  const latest = useRef({ chat, context, sessionId });
  latest.current = { chat, context, sessionId };

  const ask = useCallback((text: string, withContext: ChatContext | null, fromComposer = false) => {
    const { chat: current, sessionId: id } = latest.current;
    const question: Asked = { text, context: withContext, at: Date.now(), sessionId: id, settled: false };
    setAsked(question);
    const settle = () => setAsked((current) => (current === question ? { ...question, settled: true } : current));
    // `send` resolves when the whole turn has ended, not when it starts: never wait on it. It says whether a run started;
    // if none did (a failed create, a 401, a busy answer), the question goes back into the box the reader typed it in.
    current.send(text, withContext).then((started) => {
      settle();
      if (!started && fromComposer) {
        restoreCount.current += 1;
        setRestored({ text, nonce: restoreCount.current });
      }
    }, settle);
  }, []);

  const onSend = useCallback((text: string) => ask(text, latest.current.context, true), [ask]);
  const onPick = useCallback((prompt: string) => ask(prompt, latest.current.context), [ask]);
  const onStop = useCallback(() => latest.current.chat.stop(), []);

  const running = isActive(run.phase);
  const model: ModelState = dataUnavailable
    ? 'data-unreachable'
    : aiUnavailable
      ? 'ai-unreachable'
      : status.data?.available === false
        ? 'offline'
        : status.data && !status.data.loaded
          ? 'asleep'
          : 'ready';
  const blocked = model === 'offline' || serviceUnavailable || countryUnknown;

  const composerRef = useRef<HTMLTextAreaElement>(null);

  // After a turn, focus goes back to the box, unless the reader has moved to something outside the page.
  const wasRunning = useRef({ id: sessionId, running });
  useEffect(() => {
    const before = wasRunning.current;
    wasRunning.current = { id: sessionId, running };
    if (before.id !== sessionId || !before.running || running) return;
    const active = document.activeElement;
    if (!active || active === document.body || active.closest('main')) composerRef.current?.focus();
  }, [sessionId, running]);

  const announcement = useAnnouncement(sessionId, run);

  const notFound = sessionQuery.error instanceof NotFoundError || deniedUsSession;
  // The question is shown until the run has started, in the chat it was asked in.
  const pending =
    asked && !asked.settled && (asked.sessionId === sessionId || (asked.sessionId === undefined && run.phase !== 'idle'))
      ? asked
      : null;
  // The question to ask again when a turn failed before the stream said what it was.
  const askedHere = asked && (asked.sessionId === sessionId || asked.sessionId === undefined) ? asked : null;
  const retry = useCallback(
    (text: string, withContext: ChatContext | null) => ask(text, withContext),
    [ask],
  );
  const savedMessages = useMemo(
    () => !canSeeUs(me) && messages?.some((message) => message.cross_country)
      ? messages.filter((message) => !message.cross_country)
      : messages ?? NO_MESSAGES,
    [me, messages],
  );
  const loading = Boolean(sessionId) && !serviceUnavailable && sessionQuery.isPending && run.phase === 'idle';
  const empty = !loading && !wrongCountry && savedMessages.length === 0 && run.phase === 'idle' && !pending;
  // Not while loading: the box holds what the reader has typed.
  const hideDock = notFound || wrongCountry;

  const lastSaved = savedMessages[savedMessages.length - 1];
  const suggestionTarget =
    !notFound && !wrongCountry && !loading && !blocked && !running && pending === null
      ? run.phase === 'done' && run.final?.status === 'complete'
        ? { id: run.final.id, saved: run.final.suggestions }
        : run.phase === 'idle' && lastSaved?.role === 'assistant' && lastSaved.status === 'complete'
          ? { id: lastSaved.id, saved: lastSaved.suggestions }
          : null
      : null;
  const { suggestions, announcement: suggestionsAnnouncement } = useSuggestions({
    sessionId,
    market: sessionMarket ?? country.id,
    messageId: suggestionTarget?.id ?? null,
    savedSuggestions: suggestionTarget?.saved,
    enabled: suggestionTarget !== null,
  });

  let body;
  if (notFound) {
    body = (
      <div className={styles.missing}>
        <p className={styles.missingText}>{CHAT_NOT_FOUND}</p>
        <Link to={countryPath('/assistant')} className={styles.link}>
          {NEW_CHAT}
        </Link>
      </div>
    );
  } else if (wrongCountry) {
    body = (
      <div className={styles.loading} aria-hidden="true">
        <Skeleton width="60%" />
        <Skeleton height={64} />
      </div>
    );
  } else if (serviceUnavailable && savedMessages.length === 0 && run.phase === 'idle') {
    body = <StartingPrompts disabled onPick={onPick} />;
  } else if (loading) {
    body = (
      <div className={styles.loading} aria-hidden="true">
        <Skeleton width="60%" />
        <Skeleton height={64} />
      </div>
    );
  } else if (sessionQuery.isError && run.phase === 'idle') {
    body = <PanelError error={sessionQuery.error} onRetry={() => void sessionQuery.refetch()} />;
  } else if (empty) {
    body = <StartingPrompts disabled={blocked} onPick={onPick} />;
  } else {
    body = (
      <Conversation
        messages={savedMessages}
        run={run}
        pending={pending}
        lastAsked={askedHere}
        onRetry={retry}
        suggestions={suggestions}
        onPickSuggestion={onPick}
      />
    );
  }

  return (
    <div className={styles.page}>
      <div className={`${styles.column} ${styles.body}`}>
        <div className={styles.head}>
          <h1 className={styles.title}>{PAGE_TITLE}</h1>
          {phone && <PhoneChats />}
        </div>
        {body}
      </div>
      {!hideDock && (
        <div className={styles.dock}>
          <div className={`${styles.column} ${styles.dockInner}`}>
            <ModelNotice state={model} />
            <ContextChips value={context} onChange={setPicked} stockSymbol={stockSymbol} disabled={serviceUnavailable} />
            <Composer
              ref={composerRef}
              running={running}
              blocked={blocked}
              inputDisabled={serviceUnavailable}
              restored={restored}
              onSend={onSend}
              onStop={onStop}
            />
          </div>
        </div>
      )}
      {/* Step changes and "Answer ready", never the answer's words. */}
      <div aria-live="polite" aria-atomic="true" data-testid="assistant-live">
        <VisuallyHidden>{announcement}</VisuallyHidden>
      </div>
      {/* Announced politely once when freshly fetched next-question suggestions arrive; never steals focus. */}
      <div aria-live="polite" aria-atomic="true" data-testid="assistant-suggestions-live">
        <VisuallyHidden>{suggestionsAnnouncement}</VisuallyHidden>
      </div>
    </div>
  );
}

const NO_MESSAGES: never[] = [];

