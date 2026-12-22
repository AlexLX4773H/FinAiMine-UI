import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError, UnavailableError } from '../../data/errors';
import { env } from '../../env';
import { createTestClient, renderApp } from '../../test/harness';
import { AuthGate } from './AuthGate';

const source = vi.hoisted(() => ({ me: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source }));

const ME = { username: 'alex', role: 'admin' };
const Shell = () => <h1>The shell</h1>;

async function mount(client = createTestClient()) {
  return renderApp(
    <AuthGate>
      <Shell />
    </AuthGate>,
    { client },
  );
}

beforeEach(() => {
  source.me.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

describe('AuthGate', () => {
  it('shows the app once the user is known', async () => {
    source.me.mockResolvedValue(ME);
    await mount();
    expect(screen.getByRole('heading', { name: 'The shell' })).toBeInTheDocument();
  });

  it('is a blank page while the user is loading, with no spinner and no shell', async () => {
    source.me.mockReturnValue(new Promise(() => undefined));
    const { container } = await mount();
    expect(container).toHaveTextContent('');
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows sign-in on AuthError, in place of the shell', async () => {
    source.me.mockRejectedValue(new AuthError());
    await mount();
    expect(screen.getByRole('heading', { name: 'Sign in with your FinAiMine account' })).toBeInTheDocument();
    expect(screen.getByText('Accounts are created by your FinAiMine admin.')).toBeInTheDocument();
    expect(document.title).toBe('Sign in \u00B7 FinAiMine');
    expect(screen.getByText('FINAIMINE')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'The shell' })).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByText(/password/i)).toBeNull();
  });

  it('sign-in goes to the workspace login with next, read when it is clicked', async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    const location = { href: 'http://localhost:5173/stocks', assign };
    vi.stubGlobal('location', location);
    source.me.mockRejectedValue(new AuthError());
    await mount();
    const link = screen.getByRole('link', { name: 'Sign in' });
    expect(link).toHaveAttribute('href', `${env.workspaceUrl}/login`);

    // The address moves on after the page drew.
    location.href = 'http://localhost:5173/funds/119551?range=1Y#top';
    await user.click(link);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(
      `${env.workspaceUrl}/login?next=${encodeURIComponent('http://localhost:5173/funds/119551?range=1Y#top')}`,
    );
  });

  it('shows unavailable copy on UnavailableError, with no shell', async () => {
    source.me.mockRejectedValue(new UnavailableError('internal detail about 10.0.0.5', 503));
    await mount();
    expect(
      screen.getByText("Can't reach FinAiMine right now. Nothing is shown rather than old numbers."),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'The shell' })).toBeNull();
    // Fixed copy only, never the error's own message.
    expect(screen.queryByText(/internal detail/)).toBeNull();
  });

  it('shows unavailable copy for any other error, never its message', async () => {
    source.me.mockRejectedValue(new TypeError('x is not a function'));
    await mount();
    expect(screen.getByText(/Can't reach FinAiMine right now/)).toBeInTheDocument();
    expect(screen.queryByText(/not a function/)).toBeNull();
  });

  it('names the API host UI address as a link when opened on a different hostname', async () => {
    vi.stubGlobal('location', {
      protocol: 'http:',
      hostname: '127.0.0.1',
      port: '5173',
      pathname: '/assistant',
      href: 'http://127.0.0.1:5173/assistant',
    });
    source.me.mockRejectedValue(new UnavailableError('Failed to fetch'));
    await mount();

    const expected = 'http://localhost:5173/assistant';
    const message = screen.getByText((_, node) => node?.tagName === 'P' && node.textContent === `Open FinAiMine at ${expected}. Sign-in only works on that address.`);
    expect(message).toBeInTheDocument();
    expect(screen.getByRole('link', { name: expected })).toHaveAttribute('href', expected);
    expect(screen.queryByText(/Can't reach FinAiMine right now/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('omits the port colon when location.port is empty on a different hostname', async () => {
    vi.stubGlobal('location', {
      protocol: 'https:',
      hostname: '127.0.0.1',
      port: '',
      pathname: '/',
      href: 'https://127.0.0.1/',
    });
    source.me.mockRejectedValue(new UnavailableError('Failed to fetch'));
    await mount();

    const expected = 'https://localhost/';
    expect(screen.getByRole('link', { name: expected })).toHaveAttribute('href', expected);
  });

  it('Try again fetches the user again and then shows the app', async () => {
    const user = userEvent.setup();
    source.me.mockRejectedValueOnce(new UnavailableError()).mockResolvedValue(ME);
    await mount();
    expect(source.me).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(source.me).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('heading', { name: 'The shell' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('keeps the shell when a later check cannot reach the API, but shows sign-in once the session is gone', async () => {
    source.me.mockResolvedValueOnce(ME);
    const { client } = await mount();
    expect(screen.getByRole('heading', { name: 'The shell' })).toBeInTheDocument();

    source.me.mockRejectedValueOnce(new UnavailableError());
    await client.refetchQueries({ queryKey: ['me'] });
    expect(screen.getByRole('heading', { name: 'The shell' })).toBeInTheDocument();

    source.me.mockRejectedValueOnce(new AuthError());
    await client.refetchQueries({ queryKey: ['me'] });
    expect(await screen.findByRole('heading', { name: 'Sign in with your FinAiMine account' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'The shell' })).toBeNull();
  });
});
