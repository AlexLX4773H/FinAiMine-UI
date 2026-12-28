import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionError } from '../../data/errors';
import { createSampleSource } from '../../data/sample/generate';
import Predictions from '../../pages/Predictions';
import { renderApp, setWidth } from '../../test/harness';
import { PREDICTION_DRIFT_NOTE, rankModels } from './helpers';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  predictionsBoard: vi.fn(),
  predictionsLatest: vi.fn(),
  predictionsStock: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: source }));

const sample = createSampleSource();

beforeEach(() => {
  setWidth(1440);
  source.me.mockReset().mockResolvedValue({ username: 'reader', role: 'reader', predictions: true });
  source.predictionsBoard.mockReset().mockImplementation(() => sample.predictionsBoard());
  source.predictionsLatest.mockReset().mockImplementation((p) => sample.predictionsLatest(p));
  source.predictionsStock.mockReset().mockImplementation((s, p) => sample.predictionsStock(s, p));
});

describe('Predictions page', () => {
  it('shows separate Real guesses and Tested on past prices tables, ranks only >= 30, and prints the drift note', async () => {
    await renderApp(<Predictions />, { path: '/predictions' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Predictions' })).toBeInTheDocument();
    expect(screen.getByText(PREDICTION_DRIFT_NOTE)).toBeInTheDocument();

    const live = screen.getByRole('table', { name: 'Real guesses' });
    const bt = screen.getByRole('table', { name: 'Tested on past prices' });
    expect(within(live).getAllByRole('row')).toHaveLength(4);
    expect(within(bt).getAllByRole('row')).toHaveLength(4);
    expect(within(live).getAllByText(/\d+ of \d+/).length).toBeGreaterThan(0);
    expect(screen.getByText('Not financial advice.')).toBeInTheDocument();
  });

  it('shows too few to judge on mid horizons and pending wait text + Experimental badge on 6M/1Y', async () => {
    const user = userEvent.setup();
    await renderApp(<Predictions />, { path: '/predictions?horizon=1M' });
    expect(await screen.findAllByText('Too few to judge')).not.toHaveLength(0);

    await user.click(screen.getByRole('radio', { name: '6M (Experimental)' }));
    expect(await screen.findAllByText('Experimental')).not.toHaveLength(0);
    const live = screen.getByRole('table', { name: 'Real guesses' });
    expect(within(live).getAllByText(/No real results yet/).length).toBe(3);
    expect(within(live).queryByText('0.0%')).toBeNull();
  });

  it('shows latest guesses split into Going up and Going down and opens stock history above them with focus management and every result state', async () => {
    const user = userEvent.setup();
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    await renderApp(<Predictions />, { path: '/predictions' });
    const up = await screen.findByRole('list', { name: 'Going up' });
    const down = screen.getByRole('list', { name: 'Going down' });
    expect(within(up).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(within(down).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(within(up).getAllByText(/for about \d+ [A-Z][a-z]{2}/).length).toBeGreaterThan(0);

    const firstStockBtn = within(up).getAllByRole('button')[0];
    await user.click(firstStockBtn);
    const history = await screen.findByRole('region', { name: /guess history/i });
    const historyHeading = within(history).getByRole('heading', { level: 2 });
    expect(historyHeading).toHaveAttribute('tabindex', '-1');
    expect(historyHeading).toHaveFocus();
    expect(scrollSpy).toHaveBeenCalled();

    // History sits directly after leaderboard and before Latest guesses.
    const boardHeading = screen.getByRole('heading', { level: 2, name: /Models ·/ });
    const latestHeading = screen.getByRole('heading', { level: 2, name: /Latest guesses ·/ });
    expect(boardHeading.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(history.compareDocumentPosition(latestHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    expect(within(history).getAllByText('Right').length).toBeGreaterThan(0);
    expect(within(history).getAllByText('Wrong').length).toBeGreaterThan(0);
    expect(within(history).getAllByText('Waiting').length).toBeGreaterThan(0);
    expect(within(history).getAllByText('Not counted').length).toBeGreaterThan(0);
    expect(within(history).getByText('A later run the same day; the first one counts')).toBeInTheDocument();
    expect(within(history).getByText('Made after the next trading day had already opened')).toBeInTheDocument();
    expect(within(history).getByText('No closing price available for this session')).toBeInTheDocument();
    expect(within(history).getByText('A split or corporate action broke the price history')).toBeInTheDocument();

    // Close returns focus to the button that opened it and scrolls it into view.
    scrollSpy.mockClear();
    await user.click(within(history).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: /guess history/i })).toBeNull();
    expect(firstStockBtn).toHaveFocus();
    expect(scrollSpy).toHaveBeenCalled();
  });

  it('scrolls stock history into view on ?stock= deep link without stealing focus, and honours prefers-reduced-motion', async () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
    try {
      await renderApp(<Predictions />, { path: '/predictions?stock=RELIANCE' });
      const history = await screen.findByRole('region', { name: /guess history/i });
      const historyHeading = within(history).getByRole('heading', { level: 2 });
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
      expect(historyHeading).not.toHaveFocus();
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it('hides predictions for viewers without permission and handles 403', async () => {
    source.me.mockResolvedValue({ username: 'guest', role: 'viewer', predictions: false });
    const denied = await renderApp(<Predictions />, { path: '/predictions' });
    expect(await screen.findByText("Predictions aren't available for this account")).toBeInTheDocument();
    expect(source.predictionsBoard).not.toHaveBeenCalled();
    denied.unmount();

    source.me.mockResolvedValue({ username: 'reader', role: 'reader', predictions: true });
    source.predictionsBoard.mockRejectedValue(new ActionError("You don't have permission to view predictions.", 403));
    await renderApp(<Predictions />, { path: '/predictions' });
    expect(await screen.findByText("Predictions aren't available for this account")).toBeInTheDocument();
  });

  it('ranks only models with at least 30 counted real guesses', async () => {
    const board = await sample.predictionsBoard();
    const ranked = rankModels(board.models, '1M');
    expect(ranked.every((r) => r.rank === null)).toBe(true);
    const short = rankModels(board.models, '1D');
    expect(short[0].rank).toBe(1);
    expect(short[1].rank).toBe(2);
  });

  it('uses null days/stocks on backtest scores and shows periods and date range without printing 0 days or 0 stocks', async () => {
    const board = await sample.predictionsBoard();
    for (const model of board.models) {
      for (const s of model.scores) {
        expect(typeof s.live.days).toBe('number');
        expect(typeof s.live.stocks).toBe('number');
        expect(s.backtest).not.toBeNull();
        expect(s.backtest?.days).toBeNull();
        expect(s.backtest?.stocks).toBeNull();
        expect(s.backtest?.periods).toBe(24);
      }
    }

    await renderApp(<Predictions />, { path: '/predictions' });
    const btHeading = await screen.findByRole('heading', { name: 'Tested on past prices' });
    const btSection = btHeading.closest('section') as HTMLElement;
    expect(within(btSection).getByText(/24 periods · 1 Dec 2025 – 30 Nov 2026 · Separate from real guesses/)).toBeInTheDocument();
    expect(within(btSection).queryByText(/\b0 days\b/i)).toBeNull();
    expect(within(btSection).queryByText(/\b0 stocks\b/i)).toBeNull();
  });
});
