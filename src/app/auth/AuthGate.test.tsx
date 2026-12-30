import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError, UnavailableError } from '../../data/errors';
import { env } from '../../env';
import { createTestClient, renderApp } from '../../test/harness';
import { urlOf } from '../../test/urlOf';
import { AuthGate } from './AuthGate';

const source = vi.hoisted(() => ({ me: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const ME = { username: 'alex', role: 'admin', predictions: true };
const Shell = () => <h1>The shell</h1>;

async function mount(client = createTestClient(), services?: Parameters<typeof renderApp>[1] extends infer O ? O extends { services?: infer S } ? S : never : never) {
  return renderApp(
    <AuthGate>
      <Shell />
    </AuthGate>,
    { client, services },
  );
}

beforeEach(() => {
  source.me.mockReset();
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ enabled: false }), { status: 200 })),
  );
});

afterEach(() => vi.unstubAllGlobals());

describe('AuthGate', () => {
  it('shows the app once the user is known', async () => {
    source.me.mockResolvedValue(ME);
    await mount();
    expect(screen.getByRole('heading', { name: 'The shell' })).toBeInTheDocument();
  });

  it('is a blank page while the user is loading and Data is not known unreachable', async () => {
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

  it('sign-in goes to the scoped UI login with next, read when it is clicked', async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    const location = { href: 'http://localhost:5173/stocks', assign };
    vi.stubGlobal('location', location);
    source.me.mockRejectedValue(new AuthError());
    await mount();
    const link = screen.getByRole('link', { name: 'Sign in' });
    expect(link).toHaveAttribute('href', `${env.workspaceUrl}/ui/login`);

    // The address moves on after the page drew.
    location.href = 'http://localhost:5173/funds/119551?range=1Y#top';
    await user.click(link);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(
      `${env.workspaceUrl}/ui/login?next=${encodeURIComponent('http://localhost:5173/funds/119551?range=1Y#top')}`,
    );
  });

  it('replaces admin-only copy with Create an account link carrying encoded next when signup is enabled', async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    const location = { href: 'http://localhost:5173/stocks?tab=delivery', assign };
    vi.stubGlobal('location', location);
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      expect(urlOf(input)).toBe(`${env.workspaceUrl}/ui/signup-enabled`);
      return new Response(JSON.stringify({ enabled: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    source.me.mockRejectedValue(new AuthError());
    await mount();

    const createLink = await screen.findByRole('link', { name: 'Create an account' });
    expect(screen.queryByText('Accounts are created by your FinAiMine admin.')).toBeNull();
    expect(createLink).toHaveAttribute(
      'href',
      `${env.workspaceUrl}/ui/signup?next=${encodeURIComponent('http://localhost:5173/stocks?tab=delivery')}`,
    );

    location.href = 'http://localhost:5173/news?sentiment=bullish';
    await user.click(createLink);
    expect(assign).toHaveBeenCalledWith(
      `${env.workspaceUrl}/ui/signup?next=${encodeURIComponent('http://localhost:5173/news?sentiment=bullish')}`,
    );
  });

  it('keeps signup hidden and admin-only copy when /ui/signup-enabled returns 404 or fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ detail: 'Not Found' }), { status: 404 })),
    );
    source.me.mockRejectedValue(new AuthError());
    await mount();
    expect(screen.getByText('Accounts are created by your FinAiMine admin.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Create an account' })).toBeNull();
  });

  it('renders the shell on UnavailableError instead of blocking the whole UI', async () => {
    source.me.mockRejectedValue(new UnavailableError('internal detail about 10.0.0.5', 503));
    await mount();
    expect(screen.getByRole('heading', { name: 'The shell' })).toBeInTheDocument();
    expect(screen.queryByText(/internal detail/)).toBeNull();
  });

  it('renders the shell immediately when Data health is unreachable even while /api/me is pending', async () => {
    source.me.mockReturnValue(new Promise(() => undefined));
    await mount(createTestClient(), { data: 'unreachable', dataUnavailable: true });
    expect(screen.getByRole('heading', { name: 'The shell' })).toBeInTheDocument();
  });

  it('renders the shell for any other non-401 error without leaking its message', async () => {
    source.me.mockRejectedValue(new TypeError('x is not a function'));
    await mount();
    expect(screen.getByRole('heading', { name: 'The shell' })).toBeInTheDocument();
    expect(screen.queryByText(/not a function/)).toBeNull();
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

    // An outage does not bring back the page of the person who was signed out; signing in again (in another tab) does.
    source.me.mockRejectedValueOnce(new UnavailableError());
    await act(async () => {
      await client.refetchQueries({ queryKey: ['me'] });
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(screen.queryByRole('heading', { name: 'The shell' })).toBeNull();
    source.me.mockResolvedValueOnce(ME);
    await act(() => client.refetchQueries({ queryKey: ['me'] }));
    expect(await screen.findByRole('heading', { name: 'The shell' })).toBeInTheDocument();
  });
});
