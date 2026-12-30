import { act, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatSource } from '../../data/chat/types';
import type { ChatSession } from '../../data/contract';
import { renderApp } from '../../test/harness';
import { istDayKey } from './chatDays';
import { ChatsPanel } from './ChatsPanel';
import { resetChatRuns, useActiveRuns, useChatRunApi } from './ChatRunProvider';
import { chatTestClient, spySource, type SpySource } from './assistantTestKit';
import {
  CHATS_CLOSE,
  CHATS_EMPTY,
  CHATS_LOAD_MORE,
  CHAT_DELETE,
  CHAT_CANCEL,
  CHAT_DELETE_CONFIRM_ACTION,
  CHAT_RENAME,
  CHAT_TITLE_LABEL,
  CHAT_TITLE_SAVE,
  CHAT_TITLE_TOO_LONG,
  DAY_EARLIER,
  DAY_TODAY,
  DAY_YESTERDAY,
  chatDeleteConfirm,
} from './copy';

// 12:00 UTC on the 21st is 17:30 in Mumbai.
const NOW = new Date('2026-12-21T12:00:00Z');

function session(id: string, title: string, updated_at: string): ChatSession {
  return { id, title, context: null, created_at: updated_at, updated_at, message_count: 2 };
}

const TODAY = session('c-today', 'Delivery spikes explained', '2026-12-21T09:00:00+05:30');
const YESTERDAY = session('c-yday', 'RELIANCE against the Nifty', '2026-12-20T22:00:00+05:30');
const EARLIER = session('c-old', 'Comparing my funds', '2026-12-10T10:00:00+05:30');

type ListSessions = ChatSource['listSessions'];

function source(sessions: ChatSession[], overrides: Partial<ChatSource> = {}): SpySource {
  let rows = sessions;
  return spySource({
    listSessions: async () => ({ sessions: rows, next_cursor: null }),
    renameSession: async (id, title) => {
      const found = rows.find((row) => row.id === id) as ChatSession;
      const next = { ...found, title };
      rows = rows.map((row) => (row.id === id ? next : row));
      return next;
    },
    deleteSession: async (id) => {
      rows = rows.filter((row) => row.id !== id);
    },
    ...overrides,
  });
}

function Probe() {
  const location = useLocation();
  const runs = useActiveRuns();
  const api = useChatRunApi();
  return (
    <>
      <div data-testid="path">{location.pathname}</div>
      <div data-testid="active-runs">{runs.length}</div>
      <div data-testid="run-entries">{Object.keys(api.runs).join(',')}</div>
    </>
  );
}

async function mount(chatSource: ChatSource, path = '/assistant') {
  return renderApp(
    <>
      <Probe />
      <ChatsPanel />
    </>,
    { path, chatSource, client: chatTestClient() },
  );
}

async function openMenu(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(screen.getByRole('button', { name: `Actions for ${title}` }));
}

beforeEach(() => {
  resetChatRuns();
  // Only the clock is faked: the query client and Radix run on real timers.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  act(() => {
    resetChatRuns();
  });
  vi.useRealTimers();
});

describe('ChatsPanel', () => {
  it('lists chats grouped by day', async () => {
    await mount(source([EARLIER, TODAY, YESTERDAY]));

    const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual([DAY_TODAY, DAY_YESTERDAY, DAY_EARLIER]);

    const today = screen.getByRole('heading', { name: DAY_TODAY }).closest('section') as HTMLElement;
    expect(within(today).getByRole('link', { name: TODAY.title })).toBeInTheDocument();
    const earlier = screen.getByRole('heading', { name: DAY_EARLIER }).closest('section') as HTMLElement;
    expect(within(earlier).getByRole('link', { name: EARLIER.title })).toBeInTheDocument();
  });

  it('keeps the server order, newest first, inside a group', async () => {
    const later = session('c-later', 'Later today', '2026-12-21T11:00:00+05:30');
    await mount(source([later, TODAY]));
    const today = screen.getByRole('heading', { name: DAY_TODAY }).closest('section') as HTMLElement;
    const titles = within(today)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(titles).toEqual(['Later today', TODAY.title]);
  });

  it('opens a chat', async () => {
    const user = userEvent.setup();
    await mount(source([TODAY, YESTERDAY]));
    await user.click(screen.getByRole('link', { name: YESTERDAY.title }));
    expect(screen.getByTestId('path')).toHaveTextContent('/assistant/c-yday');
  });

  it('marks the open chat as the current page', async () => {
    await mount(source([TODAY, YESTERDAY]), '/assistant/c-yday');
    expect(screen.getByRole('link', { name: YESTERDAY.title })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: TODAY.title })).not.toHaveAttribute('aria-current');
  });

  it('renames inline and saves on Enter', async () => {
    const user = userEvent.setup();
    const chat = source([TODAY, YESTERDAY]);
    const rename = vi.spyOn(chat, 'renameSession');
    await mount(chat);

    await openMenu(user, TODAY.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
    const field = screen.getByRole('textbox', { name: CHAT_TITLE_LABEL });
    expect(field).toHaveValue(TODAY.title);
    expect(field).toHaveFocus();

    await user.clear(field);
    await user.type(field, '  Why delivery matters  {Enter}');

    expect(rename).toHaveBeenCalledExactlyOnceWith('c-today', 'Why delivery matters');
    const renamed = await screen.findByRole('link', { name: 'Why delivery matters' });
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await waitFor(() => expect(renamed).toHaveFocus());
  });

  it('keeps focus on the link when a rename moves the chat to another day', async () => {
    const user = userEvent.setup();
    // The server stamps a rename as the latest change, so an Earlier chat comes back under Today.
    let rows = [TODAY, EARLIER];
    const chat = spySource({
      listSessions: async () => ({ sessions: rows, next_cursor: null }),
      renameSession: async (id, title) => {
        const renamed = { ...EARLIER, id, title, updated_at: '2026-12-21T17:00:00+05:30' };
        rows = [renamed, TODAY];
        return renamed;
      },
    });
    await mount(chat);
    const earlier = screen.getByRole('heading', { name: DAY_EARLIER }).closest('section') as HTMLElement;
    expect(within(earlier).getByRole('link', { name: EARLIER.title })).toBeInTheDocument();

    await openMenu(user, EARLIER.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
    await user.clear(screen.getByRole('textbox', { name: CHAT_TITLE_LABEL }));
    await user.type(screen.getByRole('textbox', { name: CHAT_TITLE_LABEL }), 'Funds, revisited{Enter}');

    const moved = await screen.findByRole('link', { name: 'Funds, revisited' });
    const today = screen.getByRole('heading', { name: DAY_TODAY }).closest('section') as HTMLElement;
    expect(today).toContainElement(moved);
    expect(screen.queryByRole('heading', { name: DAY_EARLIER })).not.toBeInTheDocument();
    await waitFor(() => expect(moved).toHaveFocus());
    expect(document.body).not.toHaveFocus();
  });

  it('does not call the server when the title is unchanged', async () => {
    const user = userEvent.setup();
    const chat = source([TODAY]);
    const rename = vi.spyOn(chat, 'renameSession');
    await mount(chat);
    await openMenu(user, TODAY.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
    await user.keyboard('{Enter}');
    expect(rename).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('escape cancels a rename', async () => {
    const user = userEvent.setup();
    const chat = source([TODAY]);
    const rename = vi.spyOn(chat, 'renameSession');
    await mount(chat);

    await openMenu(user, TODAY.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
    await user.type(screen.getByRole('textbox', { name: CHAT_TITLE_LABEL }), ' and more');
    await user.keyboard('{Escape}');

    expect(rename).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: TODAY.title })).toBeInTheDocument();
  });

  it('mouse Save and Cancel keep the form open when the browser does not focus buttons on click', async () => {
    const user = userEvent.setup();
    const chat = source([TODAY]);
    const rename = vi.spyOn(chat, 'renameSession');
    await mount(chat);

    // Save: simulates Safari / Firefox-macOS where mousedown blurs the field with relatedTarget: null unless prevented.
    await openMenu(user, TODAY.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
    const field = screen.getByRole('textbox', { name: CHAT_TITLE_LABEL });
    await user.clear(field);
    await user.type(field, 'Saved by mouse');

    const save = screen.getByRole('button', { name: CHAT_TITLE_SAVE });
    const saveDown = createEvent.mouseDown(save);
    fireEvent(save, saveDown);
    if (!saveDown.defaultPrevented) fireEvent.blur(field, { relatedTarget: null });
    if (save.isConnected) fireEvent.click(save);

    expect(saveDown.defaultPrevented).toBe(true);
    await waitFor(() => expect(rename).toHaveBeenCalledExactlyOnceWith('c-today', 'Saved by mouse'));
    await screen.findByRole('link', { name: 'Saved by mouse' });

    // Cancel: mousedown keeps blur from swallowing the click, so Cancel returns focus to the chat link.
    await openMenu(user, 'Saved by mouse');
    await user.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
    const cancelField = screen.getByRole('textbox', { name: CHAT_TITLE_LABEL });
    const cancel = screen.getByRole('button', { name: CHAT_CANCEL });
    const cancelDown = createEvent.mouseDown(cancel);
    fireEvent(cancel, cancelDown);
    if (!cancelDown.defaultPrevented) fireEvent.blur(cancelField, { relatedTarget: null });
    if (cancel.isConnected) fireEvent.click(cancel);

    expect(cancelDown.defaultPrevented).toBe(true);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('link', { name: 'Saved by mouse' })).toHaveFocus());

    // Clicking outside the form (no preventDefault on mousedown) still closes on blur with null relatedTarget.
    await openMenu(user, 'Saved by mouse');
    await user.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
    const blurField = screen.getByRole('textbox', { name: CHAT_TITLE_LABEL });
    fireEvent.blur(blurField, { relatedTarget: null });
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('accepts 80 characters and refuses 81', async () => {
    const user = userEvent.setup();
    const chat = source([TODAY]);
    const rename = vi.spyOn(chat, 'renameSession');
    await mount(chat);

    await openMenu(user, TODAY.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
    const field = screen.getByRole('textbox', { name: CHAT_TITLE_LABEL });
    const save = screen.getByRole('button', { name: 'Save' });

    await user.clear(field);
    await user.click(field);
    await user.paste('x'.repeat(81));
    expect(screen.getByText(CHAT_TITLE_TOO_LONG)).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(save).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(rename).not.toHaveBeenCalled();

    await user.keyboard('{Backspace}');
    expect(screen.queryByText(CHAT_TITLE_TOO_LONG)).not.toBeInTheDocument();
    expect(save).toBeEnabled();
    await user.keyboard('{Enter}');
    expect(rename).toHaveBeenCalledExactlyOnceWith('c-today', 'x'.repeat(80));
  });

  it('refuses an empty title', async () => {
    const user = userEvent.setup();
    const chat = source([TODAY]);
    const rename = vi.spyOn(chat, 'renameSession');
    await mount(chat);
    await openMenu(user, TODAY.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_RENAME }));
    await user.clear(screen.getByRole('textbox', { name: CHAT_TITLE_LABEL }));
    await user.type(screen.getByRole('textbox', { name: CHAT_TITLE_LABEL }), '   {Enter}');
    expect(rename).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('delete asks first and leaves the open chat', async () => {
    const user = userEvent.setup();
    const chat = source([TODAY, YESTERDAY]);
    const remove = vi.spyOn(chat, 'deleteSession');
    await mount(chat, '/assistant/c-today');

    await openMenu(user, TODAY.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE }));
    expect(screen.getByText(`Delete "${TODAY.title}"?`)).toBeInTheDocument();
    expect(screen.getByText(chatDeleteConfirm(TODAY.title))).toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();

    // Cancel changes nothing.
    await user.click(screen.getByRole('menuitem', { name: CHAT_CANCEL }));
    expect(remove).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: TODAY.title })).toBeInTheDocument();

    await openMenu(user, TODAY.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete chat' }));

    expect(remove).toHaveBeenCalledExactlyOnceWith('c-today');
    await waitFor(() => expect(screen.queryByRole('link', { name: TODAY.title })).not.toBeInTheDocument());
    expect(screen.getByTestId('path')).toHaveTextContent(/^\/assistant$/);
  });

  it('deleting another chat stays on the open one', async () => {
    const user = userEvent.setup();
    await mount(source([TODAY, YESTERDAY]), '/assistant/c-today');
    await openMenu(user, YESTERDAY.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE }));
    expect(screen.getByText(`Delete "${YESTERDAY.title}"?`)).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE_CONFIRM_ACTION }));
    await waitFor(() => expect(screen.queryByRole('link', { name: YESTERDAY.title })).not.toBeInTheDocument());
    expect(screen.getByTestId('path')).toHaveTextContent('/assistant/c-today');
  });

  it('a deleted chat leaves no run entry', async () => {
    const user = userEvent.setup();
    // A turn that never ends, so the chat is running when it is deleted.
    const chat = source([TODAY], {
      send: () =>
        (async function* () {
          await new Promise(() => undefined);
          yield* [] as never[];
        })(),
    });
    function Starter() {
      const api = useChatRunApi();
      return (
        <button type="button" onClick={() => void api.send('c-today', 'Hello', null)}>
          Start a run
        </button>
      );
    }
    await renderApp(
      <>
        <Probe />
        <Starter />
        <ChatsPanel />
      </>,
      { path: '/assistant/c-today', chatSource: chat, client: chatTestClient() },
    );

    await user.click(screen.getByRole('button', { name: 'Start a run' }));
    expect(screen.getByTestId('active-runs')).toHaveTextContent('1');

    await openMenu(user, TODAY.title);
    await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE }));
    await user.click(screen.getByRole('menuitem', { name: CHAT_DELETE_CONFIRM_ACTION }));

    await waitFor(() => expect(screen.queryByRole('link', { name: TODAY.title })).not.toBeInTheDocument());
    expect(screen.getByTestId('active-runs')).toHaveTextContent('0');
    expect(screen.getByTestId('run-entries')).toBeEmptyDOMElement();
  });

  it('loads more', async () => {
    const user = userEvent.setup();
    const second = session('c-2', 'Page two chat', '2026-12-05T10:00:00+05:30');
    const listSessions = vi.fn<ListSessions>(async (cursor) =>
      cursor === 'p2'
        ? { sessions: [second], next_cursor: null }
        : { sessions: [TODAY], next_cursor: 'p2' },
    );
    await mount(spySource({ listSessions }));

    expect(screen.queryByRole('link', { name: second.title })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: CHATS_LOAD_MORE }));

    expect(await screen.findByRole('link', { name: second.title })).toBeInTheDocument();
    expect(listSessions).toHaveBeenLastCalledWith('p2');
    expect(screen.queryByRole('button', { name: CHATS_LOAD_MORE })).not.toBeInTheDocument();
  });

  it('says so when there are no chats', async () => {
    await mount(source([]));
    expect(screen.getByText(CHATS_EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('keyboard reaches every row action', async () => {
    const user = userEvent.setup();
    const chat = source([TODAY, YESTERDAY]);
    const rename = vi.spyOn(chat, 'renameSession');
    const remove = vi.spyOn(chat, 'deleteSession');
    await mount(chat);

    // Tab: the first row's link, then its menu button.
    await user.tab();
    expect(screen.getByRole('link', { name: TODAY.title })).toHaveFocus();
    await user.tab();
    const trigger = screen.getByRole('button', { name: `Actions for ${TODAY.title}` });
    expect(trigger).toHaveFocus();

    // Enter opens the menu on its first item; Enter on Rename starts the rename.
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: CHAT_RENAME })).toHaveFocus();
    await user.keyboard('{Enter}');
    const field = screen.getByRole('textbox', { name: CHAT_TITLE_LABEL });
    expect(field).toHaveFocus();

    // Escape cancels the rename and the row is back, with focus on something in the row.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(rename).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: TODAY.title })).toHaveFocus();

    // Escape closes the open menu and gives focus back to its button.
    const again = screen.getByRole('button', { name: `Actions for ${TODAY.title}` });
    again.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: TODAY.title }).closest('[aria-hidden="true"]')).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(again).toHaveFocus();

    // Delete: Enter, the question, and Cancel (focused first) backs out.
    await user.keyboard('{Enter}');
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: CHAT_DELETE })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByText(chatDeleteConfirm(TODAY.title))).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: CHAT_CANCEL })).toHaveFocus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(remove).not.toHaveBeenCalled();

    // And the confirm itself.
    await user.keyboard('{Enter}');
    await user.keyboard('{ArrowDown}{Enter}');
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: CHAT_DELETE_CONFIRM_ACTION })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(remove).toHaveBeenCalledExactlyOnceWith('c-today');
    expect(CHATS_CLOSE).toBe('Close chats');
  });
});

describe('day groups (IST)', () => {
  it('uses the day in Mumbai, not in UTC', async () => {
    // 20:00 UTC on the 20th is 01:30 IST on the 21st.
    vi.setSystemTime(new Date('2026-12-20T20:00:00Z'));
    // 23:00 IST on the 20th is 17:30 UTC on the 20th: the same UTC day as "now", the day before in India.
    const lastNight = session('c-night', 'Late last night', '2026-12-20T23:00:00+05:30');
    // 00:10 IST on the 21st is 18:40 UTC on the 20th: the 20th in UTC, the 21st in India.
    const justAfterMidnight = session('c-after', 'Just after midnight', '2026-12-21T00:10:00+05:30');
    await mount(source([justAfterMidnight, lastNight]));

    const today = screen.getByRole('heading', { name: DAY_TODAY }).closest('section') as HTMLElement;
    const yesterday = screen.getByRole('heading', { name: DAY_YESTERDAY }).closest('section') as HTMLElement;
    expect(within(today).getByRole('link', { name: 'Just after midnight' })).toBeInTheDocument();
    expect(within(yesterday).getByRole('link', { name: 'Late last night' })).toBeInTheDocument();
  });

  it('reads a UTC timestamp as the Mumbai day it falls in', async () => {
    // 19:00 UTC on the 20th is 00:30 IST on the 21st; "now" is the 21st in India.
    const utcStamp = session('c-utc', 'Stamped in UTC', '2026-12-20T19:00:00Z');
    await mount(source([utcStamp]));
    const today = screen.getByRole('heading', { name: DAY_TODAY }).closest('section') as HTMLElement;
    expect(within(today).getByRole('link', { name: 'Stamped in UTC' })).toBeInTheDocument();
  });

  it('computes the IST calendar day of an instant', () => {
    expect(istDayKey(new Date('2026-12-20T20:00:00Z').getTime())).toBe('2026-12-21');
    expect(istDayKey(new Date('2026-12-20T18:29:59Z').getTime())).toBe('2026-12-20');
    expect(istDayKey(Date.parse('2026-12-21T00:00:00+05:30'))).toBe('2026-12-21');
    expect(istDayKey(Date.parse('2026-12-20T23:59:59+05:30'))).toBe('2026-12-20');
  });
});
