import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '../../data/contract';
import { renderApp } from '../../test/harness';
import { SavedAssistantTurn } from './AssistantTurn';

const source = vi.hoisted(() => ({ me: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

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
vi.mock('../../env', () => ({ env }));

const MESSAGE: ChatMessage = {
  id: 'm1',
  role: 'assistant',
  text: 'See [bronze prices](/wiki?entry=table%3Abronze_prices) or [NSE](https://www.nseindia.com).',
  status: 'complete',
  steps: [],
  sources: [],
  context: null,
  created_at: '2026-12-09T10:00:00+05:30',
  elapsed_ms: 1200,
};

beforeEach(() => {
  source.me.mockReset();
  env.workspaceUrl = '';
});

describe('AssistantTurn wiki link permissions', () => {
  it('renders wiki links as plain text for a viewer while keeping external links', async () => {
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false, workspace_url: null });
    await renderApp(<SavedAssistantTurn message={MESSAGE} />);
    expect(screen.queryByRole('link', { name: 'bronze prices' })).not.toBeInTheDocument();
    expect(screen.getByText('bronze prices')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'NSE' })).toHaveAttribute('href', 'https://www.nseindia.com');
  });

  it('renders same-origin wiki links for a legacy reader on same-origin proxy', async () => {
    source.me.mockResolvedValue({ username: 'sam', role: 'reader', predictions: true });
    await renderApp(<SavedAssistantTurn message={MESSAGE} />);
    expect(screen.getByRole('link', { name: 'bronze prices' })).toHaveAttribute(
      'href',
      '/wiki?entry=table%3Abronze_prices',
    );
  });

  it('resolves relative wiki links against configured direct env.workspaceUrl', async () => {
    env.workspaceUrl = 'http://localhost:8090';
    source.me.mockResolvedValue({ username: 'sam', role: 'reader', predictions: true, workspace_url: '/' });
    await renderApp(<SavedAssistantTurn message={MESSAGE} />);
    expect(screen.getByRole('link', { name: 'bronze prices' })).toHaveAttribute(
      'href',
      'http://localhost:8090/wiki?entry=table%3Abronze_prices',
    );
  });

  it('renders wiki links as plain text when server sends workspace_url: null for a reader', async () => {
    source.me.mockResolvedValue({ username: 'sam', role: 'reader', predictions: true, workspace_url: null });
    await renderApp(<SavedAssistantTurn message={MESSAGE} />);
    expect(screen.queryByRole('link', { name: 'bronze prices' })).not.toBeInTheDocument();
    expect(screen.getByText('bronze prices')).toBeInTheDocument();
  });

  it('prefixes wiki links with validated HTTPS workspace_url origin for a contributor', async () => {
    source.me.mockResolvedValue({
      username: 'pat',
      role: 'contributor',
      predictions: true,
      workspace_url: 'https://data.example.com/',
    });
    await renderApp(<SavedAssistantTurn message={MESSAGE} />);
    const link = screen.getByRole('link', { name: 'bronze prices' });
    expect(link).toHaveAttribute('href', 'https://data.example.com/wiki?entry=table%3Abronze_prices');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('renders wiki links as plain text while /api/me is loading or has failed', async () => {
    source.me.mockReturnValue(new Promise(() => undefined));
    const pending = await renderApp(<SavedAssistantTurn message={MESSAGE} />);
    expect(screen.queryByRole('link', { name: 'bronze prices' })).not.toBeInTheDocument();
    pending.unmount();

    source.me.mockRejectedValue(new Error('down'));
    await renderApp(<SavedAssistantTurn message={MESSAGE} />);
    expect(screen.queryByRole('link', { name: 'bronze prices' })).not.toBeInTheDocument();
  });
});
