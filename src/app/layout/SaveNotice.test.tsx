import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { ConflictError, TooLargeError, UnavailableError } from '../../data/errors';
import { createPrefsController, type PrefsController } from '../../lib/prefs/controller';
import type { WatchlistState } from '../../lib/prefs/schema';
import type { PrefsStore } from '../../lib/prefs/store';
import { renderApp } from '../../test/harness';
import { SaveNotice } from './SaveNotice';

let controller: PrefsController | null = null;

/** A store whose saves fail with whatever `failWith` says, until it says nothing. */
function flakyStore() {
  const state = { failWith: null as Error | null, puts: 0 };
  const store: PrefsStore = {
    get: async () => ({ value: null, version: 0 }),
    put: async (_key, _value, version) => {
      state.puts += 1;
      if (state.failWith) throw state.failWith;
      return version + 1;
    },
  };
  return { state, store };
}

const add = (id: string) => (prev: WatchlistState): WatchlistState => ({ items: [...prev.items, { kind: 'stock', id }] });

async function mount(failWith: Error | null) {
  const { state, store } = flakyStore();
  state.failWith = failWith;
  controller = createPrefsController(store, 0);
  await renderApp(<SaveNotice />, { controller });
  return state;
}

async function save(key: 'watchlist' | 'layouts' | 'drawings:TCS' = 'watchlist') {
  await act(async () => {
    if (key === 'watchlist') controller!.update('watchlist', add('TCS'));
    else if (key === 'layouts') controller!.update('layouts', (prev) => ({ ...prev }));
    else controller!.update('drawings:TCS', (prev) => ({ ...prev }));
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

afterEach(() => {
  controller?.dispose();
  controller = null;
});

describe('SaveNotice', () => {
  it('shows nothing while saves land', async () => {
    await mount(null);
    await save();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says what was not saved when the server cannot be reached, and Try again sends it', async () => {
    const state = await mount(new UnavailableError());
    await save('layouts');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Changes not saved.');
    expect(alert).toHaveTextContent("Your chart layouts weren't saved.");

    state.failWith = null;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(state.puts).toBe(2);
  });

  it('names the stock a drawings save was for', async () => {
    await mount(new UnavailableError());
    await save('drawings:TCS');
    expect(await screen.findByRole('alert')).toHaveTextContent("Your drawings on TCS weren't saved.");
  });

  it('a value too large says so, offers no Try again, and can be dismissed', async () => {
    const state = await mount(new TooLargeError());
    await save('layouts');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Changes not saved.');
    expect(alert).toHaveTextContent('Your chart layouts are too large to save. Remove some to save again.');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(state.puts).toBe(1);
  });

  it("a change that lost to another tab twice says it wasn't kept", async () => {
    const { state, store } = flakyStore();
    state.failWith = new ConflictError(null, 3);
    controller = createPrefsController(store, 0);
    await renderApp(<SaveNotice />, { controller });
    await save();
    expect(await screen.findByRole('alert')).toHaveTextContent("Your change conflicted with another tab and wasn't kept.");
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lists each thing that was not saved once', async () => {
    await mount(new UnavailableError());
    await save('watchlist');
    await save('layouts');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Your watchlist wasn't saved.");
    expect(alert).toHaveTextContent("Your chart layouts weren't saved.");
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
  });
});
