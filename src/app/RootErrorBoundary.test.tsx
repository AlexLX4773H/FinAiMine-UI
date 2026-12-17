import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RootErrorBoundary } from './RootErrorBoundary';

function Broken(): never {
  throw new Error('internal detail about 10.0.0.5');
}

let reload: ReturnType<typeof vi.fn>;
// React rethrows a render error as a window error event too, which jsdom would print.
const mute = (event: ErrorEvent) => event.preventDefault();

beforeEach(() => {
  reload = vi.fn();
  vi.stubGlobal('location', { ...window.location, reload });
  // React reports a render error to the console; that is expected here.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  window.localStorage.clear();
  window.addEventListener('error', mute);
});

afterEach(() => {
  window.removeEventListener('error', mute);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('RootErrorBoundary', () => {
  it('shows what it was given while nothing throws', () => {
    render(
      <RootErrorBoundary>
        <h1>The app</h1>
      </RootErrorBoundary>,
    );
    expect(screen.getByRole('heading', { name: 'The app' })).toBeInTheDocument();
  });

  it('catches a render that throws: fixed copy, never the error, a heading with focus, and both actions', () => {
    render(
      <RootErrorBoundary>
        <Broken />
      </RootErrorBoundary>,
    );
    const heading = screen.getByRole('heading', { name: 'Something went wrong showing this page.' });
    expect(heading).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reset saved view' })).toBeInTheDocument();
    expect(screen.queryByText(/internal detail/)).toBeNull();
  });

  it('Reload reloads and touches nothing saved', async () => {
    window.localStorage.setItem('finaimine:alex:prefs', '{"schema":1,"version":1,"value":{}}');
    render(
      <RootErrorBoundary>
        <Broken />
      </RootErrorBoundary>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem('finaimine:alex:prefs')).not.toBeNull();
  });

  it("Reset saved view clears the saved settings in this browser only, then reloads; nothing else is deleted", async () => {
    const keep = ['finaimine:alex:watchlist', 'finaimine:alex:layouts', 'finaimine:alex:drawings:TCS', 'other-app:prefs'];
    for (const key of ['finaimine:alex:prefs', 'finaimine:sam:prefs', ...keep]) window.localStorage.setItem(key, 'x');
    const fetchFn = vi.fn();
    vi.stubGlobal('fetch', fetchFn);
    render(
      <RootErrorBoundary>
        <Broken />
      </RootErrorBoundary>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reset saved view' }));
    expect(window.localStorage.getItem('finaimine:alex:prefs')).toBeNull();
    expect(window.localStorage.getItem('finaimine:sam:prefs')).toBeNull();
    for (const key of keep) expect(window.localStorage.getItem(key)).toBe('x');
    expect(fetchFn).not.toHaveBeenCalled(); // the server's copy is never touched
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('still reloads when storage cannot be written', async () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });
    render(
      <RootErrorBoundary>
        <Broken />
      </RootErrorBoundary>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reset saved view' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
