import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackingCandidate, TrackingRequest } from '../data/contract';
import { ActionError, UnavailableError } from '../data/errors';
import { createTestClient, Harness, renderApp, type HarnessOptions } from '../test/harness';
import Tracking from './Tracking';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  trackingSearch: vi.fn(),
  trackingRequests: vi.fn(),
  requestTracking: vi.fn(),
}));
vi.mock('../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const CANDIDATES: TrackingCandidate[] = [
  { symbol: 'TATAPOWER', name: 'Tata Power Company Limited', exchange: 'NSE', type: 'EQUITY' },
  { symbol: 'TRENT', name: 'Trent Limited', exchange: 'NSE', type: 'EQUITY' },
];

const EXISTING: TrackingRequest = {
  symbol: 'TRENT',
  name: 'Trent Limited',
  exchange: 'NSE',
  type: 'EQUITY',
  requested_at: '2026-12-20T10:30:00+05:30',
  configured: true,
  configured_at: '2026-12-21T08:00:00+05:30',
};

beforeEach(() => {
  source.me.mockReset().mockResolvedValue({ username: 'alex', account_id: 'alex-acc', role: 'reader', predictions: true });
  source.trackingSearch.mockReset().mockResolvedValue([]);
  source.trackingRequests.mockReset().mockResolvedValue([EXISTING]);
  source.requestTracking.mockReset();
});

describe('Tracking page', () => {
  it('lists existing tracking requests with Configured and Pending badges', async () => {
    source.trackingRequests.mockResolvedValue([
      EXISTING,
      {
        symbol: 'ZOMATO',
        name: 'Zomato Limited',
        exchange: 'NSE',
        type: 'EQUITY',
        requested_at: '2026-12-22T09:15:00+05:30',
        configured: false,
        configured_at: null,
      },
    ]);
    await renderApp(<Tracking />, { path: '/tracking' });

    const table = await screen.findByRole('table');
    const trentRow = within(table).getByText('TRENT').closest('tr')!;
    const zomatoRow = within(table).getByText('ZOMATO').closest('tr')!;
    expect(within(trentRow).getByText('Configured')).toBeInTheDocument();
    expect(within(zomatoRow).getByText('Pending')).toBeInTheDocument();
    expect(screen.getByText('2 requests')).toBeInTheDocument();
  });

  it('shows persistent Rejected and On hold statuses with review timestamps in both tables', async () => {
    const user = userEvent.setup();
    const rejected: TrackingRequest = {
      symbol: 'TATAPOWER',
      name: 'Tata Power Company Limited',
      exchange: 'NSE',
      type: 'EQUITY',
      requested_at: '2026-12-20T09:15:00+05:30',
      configured: false,
      configured_at: null,
      review_status: 'rejected',
      reviewed_at: '2026-12-22T14:30:00+05:30',
    };
    const onHold: TrackingRequest = {
      symbol: 'TRENT',
      name: 'Trent Limited',
      exchange: 'NSE',
      type: 'EQUITY',
      requested_at: '2026-12-21T11:00:00+05:30',
      configured: false,
      configured_at: null,
      review_status: 'on_hold',
      reviewed_at: '2026-12-23T09:45:00+05:30',
    };
    const configuredWithStaleReview: TrackingRequest = {
      symbol: 'ZOMATO',
      name: 'Zomato Limited',
      exchange: 'NSE',
      type: 'EQUITY',
      requested_at: '2026-12-19T10:00:00+05:30',
      configured: true,
      configured_at: '2026-12-23T12:00:00+05:30',
      review_status: 'rejected',
      reviewed_at: '2026-12-20T12:00:00+05:30',
    };
    source.trackingRequests.mockResolvedValue([rejected, onHold, configuredWithStaleReview]);
    source.trackingSearch.mockResolvedValue(CANDIDATES);

    await renderApp(<Tracking />, { path: '/tracking' });
    const requestsTable = await screen.findByRole('table');
    const tataReqRow = within(requestsTable).getByText('TATAPOWER').closest('tr')!;
    const trentReqRow = within(requestsTable).getByText('TRENT').closest('tr')!;
    const zomatoReqRow = within(requestsTable).getByText('ZOMATO').closest('tr')!;

    expect(within(tataReqRow).getByText('Rejected')).toBeInTheDocument();
    expect(within(tataReqRow).getByText('22 Dec, 14:30 IST')).toBeInTheDocument();
    expect(within(trentReqRow).getByText('On hold')).toBeInTheDocument();
    expect(within(trentReqRow).getByText('23 Dec, 09:45 IST')).toBeInTheDocument();
    expect(within(zomatoReqRow).getByText('Configured')).toBeInTheDocument();
    expect(within(zomatoReqRow).queryByText('Rejected')).toBeNull();

    await user.type(screen.getByLabelText('Search by symbol or company name'), 't');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    const tables = await screen.findAllByRole('table');
    const searchTable = tables[0];
    expect(within(within(searchTable).getByText('TATAPOWER').closest('tr')!).getByText('Rejected')).toBeInTheDocument();
    expect(within(within(searchTable).getByText('TRENT').closest('tr')!).getByText('On hold')).toBeInTheDocument();
  });

  it('searches symbols, marks already-configured ones, and submits a new tracking request', async () => {
    const user = userEvent.setup();
    const created: TrackingRequest = {
      symbol: 'TATAPOWER',
      name: 'Tata Power Company Limited',
      exchange: 'NSE',
      type: 'EQUITY',
      requested_at: '2026-12-23T12:00:00+05:30',
      configured: false,
      configured_at: null,
    };
    source.trackingSearch.mockResolvedValue(CANDIDATES);
    source.requestTracking.mockResolvedValue(created);

    await renderApp(<Tracking />, { path: '/tracking' });
    const input = screen.getByLabelText('Search by symbol or company name');
    await user.type(input, 'tata');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(source.trackingSearch).toHaveBeenCalledWith('tata', 'alex', 'alex-acc'));
    const tataRow = (await screen.findByText('TATAPOWER')).closest('tr')!;
    const trentRow = screen.getAllByText('TRENT')[0].closest('tr')!;
    expect(within(trentRow).getByText('Configured')).toBeInTheDocument();
    expect(within(trentRow).queryByRole('button', { name: 'Request' })).toBeNull();

    // Update mock so post-success invalidation keeps the new request in the list.
    source.trackingRequests.mockResolvedValue([created, EXISTING]);
    await user.click(within(tataRow).getByRole('button', { name: 'Request' }));
    await waitFor(() => expect(source.requestTracking).toHaveBeenCalledWith('TATAPOWER', 'alex', 'alex-acc'));
    expect(await screen.findByText('Requested tracking for TATAPOWER.')).toBeInTheDocument();
    expect(within(tataRow).getByText('Requested')).toBeInTheDocument();
  });

  it('surfaces refused request errors without crashing', async () => {
    const user = userEvent.setup();
    source.trackingSearch.mockResolvedValue([CANDIDATES[0]]);
    source.requestTracking.mockRejectedValue(new ActionError("You don't have permission to request tracking.", 403));

    await renderApp(<Tracking />, { path: '/tracking' });
    await user.type(screen.getByLabelText('Search by symbol or company name'), 'TATA');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.click(await screen.findByRole('button', { name: 'Request' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("You don't have permission to request tracking.");
  });

  it('greys out search, request, and refresh controls and skips queries when Data is unreachable', async () => {
    await renderApp(<Tracking />, {
      path: '/tracking',
      services: { data: 'unreachable', dataUnavailable: true },
    });
    expect(screen.getByLabelText('Search by symbol or company name')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(screen.getByText('Tracking search is unavailable while Data is unreachable.')).toBeInTheDocument();
    expect(screen.getByText('Tracking requests are unavailable while Data is unreachable.')).toBeInTheDocument();
    expect(source.trackingRequests).not.toHaveBeenCalled();
    expect(source.trackingSearch).not.toHaveBeenCalled();
  });

  it('keeps the requests and results already loaded when Data drops', async () => {
    const user = userEvent.setup();
    source.trackingSearch.mockResolvedValue([CANDIDATES[0]]);
    const client = createTestClient();
    const app = (services: HarnessOptions['services']) => (
      <Harness path="/tracking" client={client} services={services}>
        <Tracking />
      </Harness>
    );
    const view = render(app({}));
    await user.type(screen.getByLabelText('Search by symbol or company name'), 'TATA');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await screen.findByRole('button', { name: 'Request' });
    const tables = screen.getAllByRole('table').length;

    view.rerender(app({ data: 'unreachable', dataUnavailable: true }));
    expect(screen.getAllByRole('table')).toHaveLength(tables);
    expect(screen.getByRole('button', { name: 'Request' })).toBeDisabled();
    expect(screen.queryByText(/unavailable while Data is unreachable/)).toBeNull();
  });

  it('shows panel error when requests fetch fails', async () => {
    source.trackingRequests.mockRejectedValue(new UnavailableError());
    await renderApp(<Tracking />, { path: '/tracking' });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Can't reach FinAiMine right now/);
  });

  it('offers no file upload on the US page: files are matched against Indian holdings', async () => {
    source.me.mockResolvedValue({ username: 'alex', account_id: 'alex-acc', role: 'writer', predictions: true, us_access: true });
    const us = await renderApp(<Tracking />, { path: '/us/tracking' });
    expect(screen.getByRole('heading', { level: 1, name: 'Tracking' })).toBeInTheDocument();
    expect(screen.queryByText(/upload/i)).toBeNull();
    us.unmount();
    await renderApp(<Tracking />, { path: '/tracking' });
    expect(screen.getByRole('button', { name: 'Upload a file' })).toBeInTheDocument();
  });

  it('works for a viewer and has no links into the Data workspace', async () => {
    const user = userEvent.setup();
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false });
    const created: TrackingRequest = {
      symbol: 'TATAPOWER',
      name: 'Tata Power Company Limited',
      exchange: 'NSE',
      type: 'EQUITY',
      requested_at: '2026-12-23T12:00:00+05:30',
      configured: false,
      configured_at: null,
    };
    source.trackingSearch.mockResolvedValue([CANDIDATES[0]]);
    source.requestTracking.mockResolvedValue(created);

    await renderApp(<Tracking />, { path: '/tracking' });
    await screen.findByRole('table');
    await user.type(screen.getByLabelText('Search by symbol or company name'), 'tata');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    await user.click(await screen.findByRole('button', { name: 'Request' }));
    expect(await screen.findByText('Requested tracking for TATAPOWER.')).toBeInTheDocument();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });
});
