import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGate } from '../app/auth/AuthGate';
import {
  clearCachedUiCsrf,
  getCachedUiCsrf,
  setCachedUiCsrf,
} from '../app/auth/uiAuth';
import type { Profile as ProfileData } from '../data/contract';
import { AccountChangedError, ActionError, AuthError } from '../data/errors';
import { UI_AUTH_EVENT_KEY } from '../data/session';
import { createTestClient, renderApp } from '../test/harness';
import { urlOf } from '../test/urlOf';
import Profile from './Profile';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  profile: vi.fn(),
  updateEmail: vi.fn(),
  changePassword: vi.fn(),
  createAccessRequest: vi.fn(),
  withdrawAccessRequest: vi.fn(),
}));
vi.mock('../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const env = vi.hoisted(() => ({
  dataUrl: '',
  aiUrl: '',
  apiUrl: '',
  workspaceUrl: '',
  dataHealthUrl: '/health/data',
  aiHealthUrl: '/health/ai',
  dataMode: 'api' as 'api' | 'sample',
  authMode: 'session' as 'session' | 'dev',
  prefs: 'server' as 'server' | 'local',
}));
vi.mock('../env', () => ({ env }));

const VIEWER_PROFILE: ProfileData = {
  username: 'maya',
  role: 'viewer',
  email: 'maya@example.com',
  access_request: null,
};

beforeEach(() => {
  env.dataMode = 'api';
  env.authMode = 'session';
  env.workspaceUrl = '';
  clearCachedUiCsrf();
  window.localStorage.clear();
  source.me.mockReset().mockResolvedValue({
    username: 'maya',
    role: 'viewer',
    predictions: false,
    workspace_url: null,
  });
  source.profile.mockReset().mockResolvedValue(VIEWER_PROFILE);
  source.updateEmail.mockReset().mockResolvedValue({ ok: true });
  source.changePassword.mockReset().mockResolvedValue({ ok: true });
  source.createAccessRequest.mockReset().mockResolvedValue({ ok: true });
  source.withdrawAccessRequest.mockReset().mockResolvedValue({ ok: true });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input) => {
      if (urlOf(input) === '/ui/csrf') {
        return new Response(JSON.stringify({ csrf_token: 'rotated-csrf-2', username: 'maya' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ enabled: false }), { status: 200 });
    }),
  );
});

afterEach(() => {
  clearCachedUiCsrf();
  vi.unstubAllGlobals();
});

describe('Profile page', () => {
  it('shows identity, access level explanations (LAN-only and trusted), and admin read-only mode', async () => {
    source.me.mockResolvedValue({
      username: 'boss',
      role: 'admin',
      predictions: true,
      workspace_url: 'https://data.example.com/',
    });
    source.profile.mockResolvedValue({
      username: 'boss',
      role: 'admin',
      email: null,
      access_request: null,
    });

    await renderApp(<Profile />, { path: '/profile' });

    expect(await screen.findByText('boss')).toBeInTheDocument();
    expect(screen.getByText(/managed outside the dashboard/i)).toBeInTheDocument();
    expect(screen.getByText(/plus tables, SQL and the wiki in the Data workspace. The workspace opens only on the home network/i)).toBeInTheDocument();
    expect(screen.getByText(/running jobs in the Data workspace, on the home network only/i)).toBeInTheDocument();
    expect(screen.getByText(/Trusted access: contributors can run code/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save email' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change password' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Request access' })).not.toBeInTheDocument();
  });

  it('saves and clears email and announces inline validation errors next to the field', async () => {
    const user = userEvent.setup();
    await renderApp(<Profile />, { path: '/profile' });

    const emailInput = await screen.findByLabelText(/Email address/);
    expect(emailInput).toHaveValue('maya@example.com');
    expect(emailInput).toHaveAttribute('autocomplete', 'email');

    source.updateEmail.mockRejectedValueOnce(new ActionError('Enter a valid email address.', 400));
    await user.clear(emailInput);
    await user.type(emailInput, 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Save email' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Enter a valid email address.');
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(emailInput.getAttribute('aria-describedby')).toContain(alert.id);

    await user.clear(emailInput);
    await user.type(emailInput, '  new@example.com  ');
    await user.click(screen.getByRole('button', { name: 'Save email' }));
    expect(source.updateEmail).toHaveBeenLastCalledWith({ email: 'new@example.com' }, 'maya');
    expect(await screen.findByRole('status')).toHaveTextContent('Email saved.');

    await user.clear(emailInput);
    await user.click(screen.getByRole('button', { name: 'Save email' }));
    expect(source.updateEmail).toHaveBeenLastCalledWith({ email: '' }, 'maya');
    expect(await screen.findByRole('status')).toHaveTextContent('Email removed.');
  });

  it('changes password without trimming, clears secrets on submit, refreshes logout CSRF, notifies sibling tabs, and maps field errors', async () => {
    const user = userEvent.setup();
    setCachedUiCsrf({ csrfToken: 'old-csrf-1', username: 'maya' });
    const client = createTestClient();

    await renderApp(<Profile />, { path: '/profile', client });

    const currentInput = await screen.findByLabelText('Current password');
    const newInput = screen.getByLabelText('New password');
    const confirmInput = screen.getByLabelText('Confirm new password');

    expect(currentInput).toHaveAttribute('autocomplete', 'current-password');
    expect(newInput).toHaveAttribute('autocomplete', 'new-password');
    expect(confirmInput).toHaveAttribute('autocomplete', 'new-password');

    await user.type(currentInput, ' old-secret-pw ');
    await user.type(newInput, ' new-secret-pw ');
    await user.type(confirmInput, ' new-secret-pw ');
    await user.click(screen.getByRole('button', { name: 'Change password' }));

    expect(source.changePassword).toHaveBeenCalledWith(
      { current: ' old-secret-pw ', new: ' new-secret-pw ', confirm: ' new-secret-pw ' },
      'maya',
    );
    expect(currentInput).toHaveValue('');
    expect(newInput).toHaveValue('');
    expect(confirmInput).toHaveValue('');
    expect(await screen.findByRole('status')).toHaveTextContent('Password changed.');

    await waitFor(() => {
      expect(getCachedUiCsrf('maya')).toEqual({ csrfToken: 'rotated-csrf-2', username: 'maya' });
    });
    expect(window.localStorage.getItem(UI_AUTH_EVENT_KEY)).toMatch(/^changed:\d+:[a-z0-9]+:[a-z0-9]+$/);
    // No password variables persisted in React Query mutation cache.
    expect(client.getMutationCache().getAll()).toHaveLength(0);

    const fieldErrorCases: [string, HTMLElement][] = [
      ['Your current password is wrong.', currentInput],
      ['Passwords are 12 to 256 characters.', newInput],
      ["The passwords don't match.", confirmInput],
    ];
    for (const [message, input] of fieldErrorCases) {
      source.changePassword.mockRejectedValueOnce(new ActionError(message, 400));
      await user.type(currentInput, 'abcdefghijkl');
      await user.type(newInput, 'abcdefghijkl');
      await user.type(confirmInput, 'abcdefghijkl');
      await user.click(screen.getByRole('button', { name: 'Change password' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(message);
      expect(input).toHaveAttribute('aria-invalid', 'true');
      expect(input.getAttribute('aria-describedby')).toContain(alert.id);
      expect(currentInput).toHaveValue('');
      expect(newInput).toHaveValue('');
      expect(confirmInput).toHaveValue('');
    }
  });

  it('catches a short or mistyped password before sending, and keeps what was typed', async () => {
    const user = userEvent.setup();
    await renderApp(<Profile />, { path: '/profile', client: createTestClient() });
    const current = await screen.findByLabelText('Current password');
    const next = screen.getByLabelText('New password');
    const confirm = screen.getByLabelText('Confirm new password');
    const submit = screen.getByRole('button', { name: 'Change password' });

    await user.type(current, 'abcdefghijkl');
    await user.type(next, 'short');
    await user.click(submit);
    expect(screen.getByRole('alert')).toHaveTextContent('Passwords are 12 to 256 characters.');

    await user.clear(next);
    await user.type(next, 'mnopqrstuvwx');
    await user.type(confirm, 'mnopqrstuvwy');
    await user.click(submit);
    expect(screen.getByRole('alert')).toHaveTextContent("The passwords don't match.");
    expect(current).toHaveValue('abcdefghijkl');
    expect(next).toHaveValue('mnopqrstuvwx');
    expect(source.changePassword).not.toHaveBeenCalled();
  });

  it('shows only strictly higher roles, handles request errors, and withdraws a pending request including stale 409 refresh', async () => {
    const user = userEvent.setup();
    await renderApp(<Profile />, { path: '/profile' });

    const roleSelect = await screen.findByLabelText('Requested access level');
    expect(within(roleSelect).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Reader',
      'Reader+',
      'Writer',
      'Contributor',
    ]);

    await user.selectOptions(roleSelect, 'contributor');
    expect(screen.getByText(/Trusted access: contributors can run notebooks and code/i)).toBeInTheDocument();

    source.createAccessRequest.mockRejectedValueOnce(new ActionError('Add an email address first.', 400));
    await user.type(screen.getByLabelText(/Reason/), 'Need notebooks');
    await user.click(screen.getByRole('button', { name: 'Request access' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Add an email address first.');

    source.profile.mockResolvedValue({
      ...VIEWER_PROFILE,
      access_request: {
        id: '15',
        requested_role: 'contributor',
        reason: 'Need notebooks',
        status: 'pending',
        created_at: '2026-12-24T10:00:00Z',
      },
    });
    await user.click(screen.getByRole('button', { name: 'Request access' }));
    expect(source.createAccessRequest).toHaveBeenLastCalledWith(
      { requested_role: 'contributor', reason: 'Need notebooks' },
      'maya',
    );
    expect(await screen.findByText('Pending')).toBeInTheDocument();
    expect(screen.getByText(/Withdraw your pending access request before changing your email/i)).toBeInTheDocument();

    source.withdrawAccessRequest.mockRejectedValueOnce(new ActionError('This request is no longer pending.', 409));
    source.profile.mockResolvedValue({
      ...VIEWER_PROFILE,
      role: 'reader',
      access_request: {
        id: '15',
        requested_role: 'reader',
        reason: 'Need notebooks',
        status: 'approved',
        created_at: '2026-12-24T10:00:00Z',
      },
    });
    await user.click(screen.getByRole('button', { name: 'Withdraw request' }));
    expect(source.withdrawAccessRequest).toHaveBeenCalledWith('15', 'maya');
    await waitFor(() => expect(screen.getByText('Approved')).toBeInTheDocument());

    // Reader sees Reader+, Writer and Contributor.
    const nextSelect = await screen.findByLabelText('Requested access level');
    expect(within(nextSelect).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Reader+',
      'Writer',
      'Contributor',
    ]);
  });

  it('shows Reader+ access level description, badge, and lets Reader+ request only Writer or Contributor', async () => {
    source.me.mockResolvedValue({
      username: 'pat',
      role: 'reader_plus',
      predictions: true,
      us_access: true,
      workspace_url: null,
    });
    source.profile.mockResolvedValue({
      username: 'pat',
      role: 'reader_plus',
      email: 'pat@example.com',
      access_request: null,
    });

    await renderApp(<Profile />, { path: '/profile' });

    expect(await screen.findByText('Adds US stocks, to everything a Reader sees.')).toBeInTheDocument();
    expect(screen.getAllByText('Reader+').length).toBeGreaterThanOrEqual(2);
    const select = screen.getByLabelText('Requested access level');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Writer', 'Contributor']);
    const levels = screen.getByRole('region', { name: 'Access levels' });
    const names = [...levels.querySelectorAll('li')].map((li) => li.firstElementChild?.firstElementChild?.textContent);
    expect(names).toEqual(['Viewer', 'Reader', 'Reader+', 'Writer', 'Contributor']);
  });

  it('rechecks profile and me on manual Refresh and window focus', async () => {
    const user = userEvent.setup();
    await renderApp(<Profile />, { path: '/profile' });
    await screen.findByText('maya');

    const initialMeCalls = source.me.mock.calls.length;
    const initialProfileCalls = source.profile.mock.calls.length;

    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => {
      expect(source.me.mock.calls.length).toBeGreaterThan(initialMeCalls);
      expect(source.profile.mock.calls.length).toBeGreaterThan(initialProfileCalls);
    });

    const beforeFocusMe = source.me.mock.calls.length;
    const beforeFocusProfile = source.profile.mock.calls.length;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => {
      expect(source.me.mock.calls.length).toBeGreaterThan(beforeFocusMe);
      expect(source.profile.mock.calls.length).toBeGreaterThan(beforeFocusProfile);
    });
  });

  it('routes 401 to SignIn and rejects mismatched profile replies / 412 through AuthGate', async () => {
    source.profile.mockResolvedValue({ ...VIEWER_PROFILE, username: 'someone-else' });
    const client = createTestClient();

    await renderApp(
      <AuthGate>
        <Profile />
      </AuthGate>,
      { path: '/profile', client },
    );

    // Mismatched username reply triggers AccountChangedError -> invalidates ['me'].
    await waitFor(() => expect(source.me.mock.calls.length).toBeGreaterThanOrEqual(2));

    source.me.mockRejectedValue(new AuthError());
    source.profile.mockRejectedValue(new AuthError());
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['me'] });
    });
    expect(await screen.findByRole('heading', { name: 'Sign in with your FinAiMine account' })).toBeInTheDocument();
  });

  it('handles 412 on password submit via AuthGate without looping', async () => {
    const user = userEvent.setup();
    source.changePassword.mockRejectedValueOnce(new AccountChangedError());
    await renderApp(
      <AuthGate>
        <Profile />
      </AuthGate>,
      { path: '/profile' },
    );

    await screen.findByLabelText('Current password');
    const initialMe = source.me.mock.calls.length;
    await user.type(screen.getByLabelText('Current password'), 'abcdefghijkl');
    await user.type(screen.getByLabelText('New password'), 'mnopqrstuvwx');
    await user.type(screen.getByLabelText('Confirm new password'), 'mnopqrstuvwx');
    await user.click(screen.getByRole('button', { name: 'Change password' }));

    await waitFor(() => expect(source.me.mock.calls.length).toBeGreaterThan(initialMe));
  });

  it('disables all writes in sample mode', async () => {
    env.dataMode = 'sample';
    await renderApp(<Profile />, { path: '/profile' });

    expect(await screen.findByText(/disabled in sample or dev mode/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Email address/)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save email' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Change password' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Request access' })).toBeDisabled();
  });
});
