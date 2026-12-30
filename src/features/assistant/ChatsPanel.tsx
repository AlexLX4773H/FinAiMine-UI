import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, Ellipsis, Pencil, Trash2, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Link, useMatch, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useCountry, useCountryPath } from '../../app/country/CountryContext';
import { useServiceStatus } from '../../app/services/serviceStatus';
import menu from '../../components/menu.module.css';
import { PanelError } from '../../components/PanelError';
import { Skeleton } from '../../components/Skeleton';
import type { ChatSession } from '../../data/contract';
import { groupByDay } from './chatDays';
import styles from './ChatsPanel.module.css';
import {
  AI_UNREACHABLE,
  CHATS_EMPTY,
  CHATS_LOAD_MORE,
  CHAT_CANCEL,
  CHAT_DELETE,
  CHAT_DELETE_CONFIRM_ACTION,
  CHAT_DELETE_FAILED,
  CHAT_RENAME,
  CHAT_RENAME_FAILED,
  CHAT_TITLE_LABEL,
  CHAT_TITLE_SAVE,
  CHAT_TITLE_TOO_LONG,
  DATA_REQUIRED_FOR_CHAT,
  MAX_TITLE_CHARS,
  chatActionsLabel,
  chatDeleteConfirm,
} from './copy';
import { useChatSessions, useDeleteSession, useRenameSession } from './queries';

const SKELETON_ROWS = 4;
const ICON_SIZE = 16;
const ICON_STROKE = 1.5;

type TitleProblem = 'empty' | 'long' | null;

function titleProblem(title: string): TitleProblem {
  const trimmed = title.trim();
  if (trimmed.length === 0) return 'empty';
  if (trimmed.length > MAX_TITLE_CHARS) return 'long';
  return null;
}

interface ChatRowProps {
  session: ChatSession;
  selected: boolean;
  /** The id of the chat whose link should take focus once its row shows it again. The panel acts on it, since a rename can move the row to another day. */
  requestFocus: (id: string | null) => void;
}

function ChatRow({ session, selected, requestFocus }: ChatRowProps) {
  const navigate = useNavigate();
  const countryPath = useCountryPath();
  const rename = useRenameSession();
  const remove = useDeleteSession();
  const problemId = useId();

  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(session.title);
  const [confirming, setConfirming] = useState(false);

  const fieldRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLDivElement>(null);
  // Set by Rename: when the menu has closed, focus goes to the field instead of back to the menu's button.
  const focusField = useRef(false);

  // The question opens on its safer answer.
  useEffect(() => {
    if (confirming) cancelRef.current?.focus();
  }, [confirming]);

  // Whether this chat is still the open one when a slow delete has finished.
  const openNow = useRef(selected);
  useEffect(() => {
    openNow.current = selected;
    return () => {
      openNow.current = false;
    };
  }, [selected]);

  const problem = titleProblem(draft);

  const startRename = () => {
    setDraft(session.title);
    setRenaming(true);
    focusField.current = true;
  };

  const stopRename = (refocus: boolean) => {
    if (refocus) requestFocus(session.id);
    setRenaming(false);
  };

  const save = () => {
    if (problem || rename.isPending) return;
    const title = draft.trim();
    if (title === session.title) {
      stopRename(true);
      return;
    }
    // Asked for before the save: a rename can move the row to another day, and the row that mounts there looks for this.
    requestFocus(session.id);
    rename.mutate(
      { id: session.id, title },
      {
        onSuccess: () => stopRename(true),
        onError: () => {
          requestFocus(null);
          toast.error(CHAT_RENAME_FAILED);
        },
      },
    );
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    save();
  };

  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') return;
    // Handled here: the dock drawer must not close on the same key.
    event.preventDefault();
    event.stopPropagation();
    stopRename(true);
  };

  // Moving off the whole form (not to its own buttons) gives up the rename.
  const onFormBlur = (event: FocusEvent<HTMLFormElement>) => {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    if (rename.isPending) return;
    stopRename(false);
  };

  const confirmDelete = () => {
    remove.mutateAsync(session.id).then(
      () => {
        if (openNow.current) void navigate(countryPath('/assistant'));
      },
      () => toast.error(CHAT_DELETE_FAILED),
    );
  };


  return (
    <li className={styles.row} data-selected={selected || undefined}>
      {renaming ? (
        <form className={styles.renameForm} onSubmit={onSubmit} onBlur={onFormBlur} noValidate>
          <input
            ref={fieldRef}
            aria-label={CHAT_TITLE_LABEL}
            className={styles.field}
            type="text"
            value={draft}
            autoComplete="off"
            aria-invalid={problem === 'long' ? true : undefined}
            aria-describedby={problem === 'long' ? problemId : undefined}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onFieldKey}
          />
          <button
            type="submit"
            className={styles.iconButton}
            aria-label={CHAT_TITLE_SAVE}
            disabled={problem !== null || rename.isPending}
            onMouseDown={(event) => event.preventDefault()}
          >
            <Check size={ICON_SIZE} strokeWidth={ICON_STROKE} aria-hidden />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={CHAT_CANCEL}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => stopRename(true)}
          >
            <X size={ICON_SIZE} strokeWidth={ICON_STROKE} aria-hidden />
          </button>
          {problem === 'long' && (
            <p id={problemId} className={styles.problem}>
              {CHAT_TITLE_TOO_LONG}
            </p>
          )}
        </form>
      ) : (
        <Link
          data-chat-id={session.id}
          to={countryPath(`/assistant/${session.id}`)}
          className={styles.link}
          aria-current={selected ? 'page' : undefined}
        >
          <span className={styles.title}>{session.title}</span>
        </Link>
      )}
      <DropdownMenu.Root modal={false} onOpenChange={(open) => !open && setConfirming(false)}>
        <DropdownMenu.Trigger className={styles.menuButton} aria-label={chatActionsLabel(session.title)}>
          <Ellipsis size={ICON_SIZE} strokeWidth={ICON_STROKE} aria-hidden />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className={menu.menu}
            align="end"
            sideOffset={4}
            onCloseAutoFocus={(event) => {
              if (!focusField.current) return;
              focusField.current = false;
              event.preventDefault();
              fieldRef.current?.focus();
              fieldRef.current?.select();
            }}
          >
            {confirming ? (
              <>
                <DropdownMenu.Label className={`${menu.label} ${styles.confirmLabel}`}>
                  {chatDeleteConfirm(session.title)}
                </DropdownMenu.Label>
                <DropdownMenu.Item key="confirm" className={menu.item} onSelect={confirmDelete}>
                  <Trash2 size={14} strokeWidth={ICON_STROKE} aria-hidden />
                  {CHAT_DELETE_CONFIRM_ACTION}
                </DropdownMenu.Item>
                <DropdownMenu.Item key="cancel" ref={cancelRef} className={menu.item}>
                  {CHAT_CANCEL}
                </DropdownMenu.Item>
              </>
            ) : (
              <>
                <DropdownMenu.Item key="rename" className={menu.item} onSelect={startRename}>
                  <Pencil size={14} strokeWidth={ICON_STROKE} aria-hidden />
                  {CHAT_RENAME}
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  key="delete"
                  className={menu.item}
                  onSelect={(event) => {
                    // Stay open: the menu turns into the question.
                    event.preventDefault();
                    setConfirming(true);
                  }}
                >
                  <Trash2 size={14} strokeWidth={ICON_STROKE} aria-hidden />
                  {CHAT_DELETE}
                </DropdownMenu.Item>
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </li>
  );
}

/** The Chats tab of the dock: every chat, grouped by day in the screen's time zone, with rename and a confirmed delete. */
export function ChatsPanel() {
  const country = useCountry();
  const { aiUnavailable, dataUnavailable, retry } = useServiceStatus();
  const query = useChatSessions();
  const inOpen = useMatch('/assistant/:sessionId');
  const usOpen = useMatch('/us/assistant/:sessionId');
  const open = inOpen ?? usOpen;
  const openId = open?.params.sessionId;
  // A fresh object for every request, so asking again runs the effect below again.
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const requestFocus = useCallback((id: string | null) => setFocus(id ? { id } : null), []);

  const pages = query.data?.pages;
  const sections = useMemo(
    () => groupByDay(pages?.flatMap((page) => page.sessions) ?? [], Date.now(), country.timeZone),
    [pages, country.timeZone],
  );
  const headingBase = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  // After a rename or a cancel the chat's link takes focus. The row may be remounted under another day when the list
  // reloads, so the request stands until the list has settled, and it lapses if the reader has moved on meanwhile.
  useEffect(() => {
    if (!focus) return;
    const link = panelRef.current?.querySelector<HTMLAnchorElement>(`a[data-chat-id="${CSS.escape(focus.id)}"]`);
    const active = document.activeElement;
    const free = !active || active === document.body || active === link || active.closest('form') !== null;
    if (!free) {
      setFocus(null);
      return;
    }
    if (!link) return;
    link.focus();
    if (!query.isFetching) setFocus(null);
  }, [focus, query.isFetching, sections]);

  if (dataUnavailable || aiUnavailable) {
    return (
      <div className={styles.panel}>
        <p className={styles.empty}>{dataUnavailable ? DATA_REQUIRED_FOR_CHAT : AI_UNREACHABLE}</p>
        <button type="button" className={styles.more} onClick={retry}>
          Retry
        </button>
      </div>
    );
  }
  if (query.isPending) {
    return (
      <div className={styles.loading} aria-hidden="true">
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <Skeleton key={index} height={20} />
        ))}
      </div>
    );
  }
  if (query.isError) {
    return <PanelError error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (sections.length === 0) return <p className={styles.empty}>{CHATS_EMPTY}</p>;

  return (
    <div ref={panelRef} className={styles.panel}>
      {sections.map(({ group, sessions }) => (
        <section key={group} aria-labelledby={`${headingBase}-${group}`} className={styles.section}>
          <h2 id={`${headingBase}-${group}`} className={styles.day}>
            {group}
          </h2>
          <ul className={styles.list}>
            {sessions.map((session) => (
              <ChatRow key={session.id} session={session} selected={session.id === openId} requestFocus={requestFocus} />
            ))}
          </ul>
        </section>
      ))}
      {query.hasNextPage && (
        <button
          type="button"
          className={styles.more}
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {CHATS_LOAD_MORE}
        </button>
      )}
    </div>
  );
}
