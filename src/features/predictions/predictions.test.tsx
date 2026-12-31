import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionError } from '../../data/errors';
import type { PredictionBoard, PredictionLatest, PredictionLatestGuess } from '../../data/contract';
import { createSampleSource } from '../../data/sample/generate';
import { defaultFor } from '../../lib/prefs/schema';
import Predictions from '../../pages/Predictions';
import { renderApp, setWidth } from '../../test/harness';
import { createMemoryStore } from '../../test/memoryStore';
import { concentrationNote, directionConcentration, formatPreviousGuess, guessWord, matchesGuess, PREDICTION_DRIFT_NOTE, rankModels } from './helpers';

const source = vi.hoisted(() => ({
  me: vi.fn(),
  predictionsBoard: vi.fn(),
  predictionsLatest: vi.fn(),
  predictionsStock: vi.fn(),
}));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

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
    expect(within(live).getAllByRole('row')).toHaveLength(5);
    expect(within(bt).getAllByRole('row')).toHaveLength(5);
    expect(within(live).getAllByText(/\d+ of \d+/).length).toBeGreaterThan(0);
    expect(screen.getByText('Not financial advice.')).toBeInTheDocument();
  });

  it('shows active and historical groups in ModelPicker, updates URL, and avoids stale rows while loading', async () => {
    const user = userEvent.setup();
    await renderApp(<Predictions />, { path: '/predictions' });
    const picker = await screen.findByRole('group', { name: 'Prediction model' });
    const active = within(picker).getByRole('group', { name: 'Active models' });
    const historical = within(picker).getByRole('group', { name: 'Historical models' });
    expect(within(active).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Market-wide',
      'Stock-specific',
      'Sector peers',
    ]);
    expect(within(historical).getByRole('button', { name: /Mean Reversion/ })).toBeInTheDocument();

    let resolveNext!: (v: PredictionLatest) => void;
    source.predictionsLatest.mockImplementationOnce(
      () =>
        new Promise<PredictionLatest>((resolve) => {
          resolveNext = resolve;
        }),
    );
    await user.click(within(active).getByRole('button', { name: 'Stock-specific' }));
    // Previous Market-wide latest guesses must not remain visible while Stock-specific loads.
    expect(screen.queryByRole('heading', { level: 2, name: /Latest guesses · Market-wide/ })).toBeNull();
    expect(screen.getByRole('heading', { level: 2, name: /Latest guesses · Stock-specific · 1D/ })).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Going up' })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Going down' })).toBeNull();
    resolveNext(await sample.predictionsLatest({ model: 'stock-gb', horizon: '1D' }));
    expect(await screen.findByRole('heading', { level: 2, name: /Latest guesses · Stock-specific · 1D/ })).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Going up' })).toBeInTheDocument();
  });

  it('preserves historical model deep links', async () => {
    await renderApp(<Predictions />, { path: '/predictions?model=momentum_v1' });
    const picker = await screen.findByRole('group', { name: 'Prediction model' });
    expect(within(picker).getByRole('button', { name: /Mean Reversion/ })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByRole('heading', { level: 2, name: /Latest guesses · Mean Reversion · 1D/ })).toBeInTheDocument();
  });

  it('shows too few to judge on mid horizons and pending wait text + Experimental badge on 6M/1Y', async () => {
    const user = userEvent.setup();
    await renderApp(<Predictions />, { path: '/predictions?horizon=1M' });
    expect(await screen.findAllByText('Too few to judge')).not.toHaveLength(0);

    await user.click(screen.getByRole('radio', { name: '6M (Experimental)' }));
    expect(await screen.findAllByText('Experimental')).not.toHaveLength(0);
    const live = screen.getByRole('table', { name: 'Real guesses' });
    expect(within(live).getAllByText(/No real results yet/).length).toBe(4);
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

    // History sits directly after Real guesses and Tested on past prices, and before Latest guesses.
    const liveHeading = screen.getByRole('heading', { level: 2, name: /^Real guesses ·/ });
    const btHeading = screen.getByRole('heading', { level: 2, name: /^Tested on past prices ·/ });
    const latestHeading = screen.getByRole('heading', { level: 2, name: /^Latest guesses ·/ });
    expect(liveHeading.compareDocumentPosition(btHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(btHeading.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    const btHeading = await screen.findByRole('heading', { level: 2, name: /^Tested on past prices ·/ });
    const btSection = btHeading.closest('section') as HTMLElement;
    expect(within(btSection).getByText(/24 periods · 1 Dec 2025 – 30 Nov 2026 · Separate from real guesses/)).toBeInTheDocument();
    expect(within(btSection).queryByText(/\b0 days\b/i)).toBeNull();
    expect(within(btSection).queryByText(/\b0 stocks\b/i)).toBeNull();
  });

  it('minimises and reopens each card independently, saves tile ids, and avoids flashing skeletons when minimised', async () => {
    const store = createMemoryStore();
    const user = userEvent.setup();
    const first = await renderApp(<Predictions />, { path: '/predictions?stock=RELIANCE', controller: store.controller });
    await screen.findByRole('table', { name: 'Real guesses' });
    await screen.findByRole('table', { name: 'Tested on past prices' });
    await screen.findByRole('region', { name: /guess history/i });
    await screen.findByRole('list', { name: 'Going up' });

    // Every section card has its own arrow; the model picker does not.
    const picker = screen.getByRole('group', { name: 'Prediction model' });
    expect(within(picker).queryByRole('button', { name: /^Minimise / })).toBeNull();

    // Minimise Real guesses only.
    await user.click(screen.getByRole('button', { name: 'Minimise Real guesses' }));
    expect(screen.getByRole('button', { name: 'Open Real guesses' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('table', { name: 'Real guesses' })).toBeNull();
    expect(screen.getByRole('table', { name: 'Tested on past prices' })).toBeInTheDocument();

    // Minimise Tested on past prices, Guess history, Latest guesses.
    await user.click(screen.getByRole('button', { name: 'Minimise Tested on past prices' }));
    await user.click(screen.getByRole('button', { name: 'Minimise Guess history' }));
    await user.click(screen.getByRole('button', { name: 'Minimise Latest guesses' }));
    expect(screen.queryByRole('searchbox', { name: 'Search guesses' })).toBeNull();

    await act(async () => {
      await store.controller.flushAll();
    });
    const saved = store.puts.filter((p) => p.key === 'prefs').pop()?.value as { tilesClosed?: string[] } | undefined;
    expect(saved?.tilesClosed).toEqual([
      'predictions.live',
      'predictions.backtest',
      'predictions.history',
      'predictions.latest',
    ]);

    // Reopen only Real guesses and verify the others stay minimised.
    await user.click(screen.getByRole('button', { name: 'Open Real guesses' }));
    expect(screen.getByRole('table', { name: 'Real guesses' })).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Tested on past prices' })).toBeNull();
    first.unmount();

    // Remount with the board still loading: minimised score cards keep their frames with no skeleton inside.
    let resolveBoard!: (v: PredictionBoard) => void;
    source.predictionsBoard.mockImplementationOnce(() => new Promise<PredictionBoard>((resolve) => { resolveBoard = resolve; }));
    const loadingStore = createMemoryStore();
    loadingStore.seed('prefs', { ...defaultFor('prefs'), tilesClosed: ['predictions.live', 'predictions.backtest'] });
    const loadingView = await renderApp(<Predictions />, { path: '/predictions', controller: loadingStore.controller });
    expect(loadingView.container.querySelector('[aria-busy="true"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Open Real guesses' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Open Tested on past prices' })).toHaveAttribute('aria-expanded', 'false');
    resolveBoard(await sample.predictionsBoard());
    await screen.findByRole('list', { name: 'Going up' });
  });

  it('opens a minimised history card and focuses its heading when picking a stock, but leaves it minimised on a ?stock= deep link', async () => {
    const user = userEvent.setup();
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    const store = createMemoryStore();
    store.seed('prefs', { ...defaultFor('prefs'), tilesClosed: ['predictions.history'] });

    const first = await renderApp(<Predictions />, { path: '/predictions?stock=RELIANCE', controller: store.controller });
    const deepHistory = await screen.findByRole('region', { name: /guess history/i });
    expect(deepHistory).toHaveAttribute('data-closed', 'true');
    expect(screen.getByRole('button', { name: 'Open Guess history' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(deepHistory).getByRole('heading', { level: 2 })).not.toHaveFocus();
    expect(deepHistory.parentElement).toHaveAttribute('data-closed', 'true');
    first.unmount();

    // Picking a stock from Latest guesses opens the minimised history card and focuses its heading.
    const secondStore = createMemoryStore();
    secondStore.seed('prefs', { ...defaultFor('prefs'), tilesClosed: ['predictions.history'] });
    await renderApp(<Predictions />, { path: '/predictions?stock=RELIANCE', controller: secondStore.controller });
    const up = await screen.findByRole('list', { name: 'Going up' });
    await user.click(within(up).getAllByRole('button')[0]);
    const opened = await screen.findByRole('region', { name: /guess history/i });
    expect(opened).not.toHaveAttribute('data-closed');
    expect(opened.parentElement).not.toHaveAttribute('data-closed');
    expect(screen.getByRole('button', { name: 'Minimise Guess history' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(opened).getByRole('heading', { level: 2 })).toHaveFocus();
  });
});

describe('directionConcentration and concentration note', () => {
  const guess = (symbol: string, dir: 'UP' | 'DOWN', pct: number, date = '2026-12-09'): PredictionLatestGuess => ({
    symbol,
    name: `${symbol} Ltd`,
    logo_url: null,
    as_of_date: date,
    target_date: '2026-12-10',
    direction: dir,
    predicted_return_pct: pct,
    close: 100,
    implied_close: 100 * (1 + pct / 100),
    previous: null,
  });

  const makeLatest = (model: string, guesses: PredictionLatestGuess[], horizon: '1D' | '3M' = '1D'): PredictionLatest => ({
    as_of: '2026-12-09',
    source: 'test',
    model,
    horizon,
    run_at: '2026-12-09T18:10:00+05:30',
    guesses,
  });

  it('uses integer boundaries for minimum count (20) and 90% share', () => {
    expect(directionConcentration(19, 0)).toBeNull();
    expect(directionConcentration(0, 19)).toBeNull();
    expect(directionConcentration(18, 2)).toEqual({ direction: 'up', count: 18, total: 20, all: false });
    expect(directionConcentration(2, 18)).toEqual({ direction: 'down', count: 18, total: 20, all: false });
    expect(directionConcentration(17, 3)).toBeNull();
    expect(directionConcentration(3, 17)).toBeNull();
    expect(directionConcentration(73, 0)).toEqual({ direction: 'up', count: 73, total: 73, all: true });
    expect(directionConcentration(5, 68)).toEqual({ direction: 'down', count: 68, total: 73, all: false });
  });

  it('shows pooled-gb explanation only for pooled-gb and only the first sentence for other models', () => {
    const all73 = directionConcentration(73, 0)!;
    expect(concentrationNote(all73, 'pooled-gb')).toBe(
      'All 73 guesses shown point up for this period. The model looks at how the whole market has moved, so many stocks often get the same answer. Read it as one view of the market, not 73 separate signals.',
    );
    const down68 = directionConcentration(5, 68)!;
    expect(concentrationNote(down68, 'pooled-gb')).toBe(
      '68 of the 73 guesses shown point down for this period. The model looks at how the whole market has moved, so many stocks often get the same answer. Read it as one view of the market, not 73 separate signals.',
    );
    expect(concentrationNote(all73, 'ridge_v2')).toBe('All 73 guesses shown point up for this period.');
    expect(concentrationNote(down68, 'ridge_v2')).toBe('68 of the 73 guesses shown point down for this period.');
  });

  it('counts direction (including rounded-zero DOWN) and mixed dates on pooled-gb, and updates when switching horizons', async () => {
    const user = userEvent.setup();
    const down73 = Array.from({ length: 73 }, (_, i) =>
      guess(`S${i}`, 'DOWN', i === 0 ? 0 : -1.5, i % 2 === 0 ? '2026-12-09' : '2026-12-08'),
    );
    const mixed = [
      ...Array.from({ length: 12 }, (_, i) => guess(`U${i}`, 'UP', 1.2)),
      ...Array.from({ length: 12 }, (_, i) => guess(`D${i}`, 'DOWN', -1.2)),
    ];
    source.predictionsLatest.mockImplementation(async (p) =>
      p?.horizon === '3M' ? makeLatest('pooled-gb', mixed, '3M') : makeLatest('pooled-gb', down73, '1D'),
    );
    await renderApp(<Predictions />, { path: '/predictions' });
    expect(
      await screen.findByText(
        'All 73 guesses shown point down for this period. The model looks at how the whole market has moved, so many stocks often get the same answer. Read it as one view of the market, not 73 separate signals.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: '3M' }));
    await screen.findByRole('heading', { level: 2, name: /Latest guesses · Market-wide · 3M/ });
    expect(screen.queryByText(/guesses shown point/)).toBeNull();
  });

  it('shows no concentration note for empty guesses or below 20 items, and factual count for non-pooled models', async () => {
    const twentyAllUp = Array.from({ length: 20 }, (_, i) => guess(`S${i}`, 'UP', 1.1));
    source.predictionsLatest.mockResolvedValueOnce(makeLatest('pooled-gb', []));
    const empty = await renderApp(<Predictions />, { path: '/predictions' });
    expect(await screen.findByText('No guesses yet')).toBeInTheDocument();
    expect(screen.queryByText(/guesses shown point/)).toBeNull();
    empty.unmount();

    source.predictionsLatest.mockResolvedValueOnce(makeLatest('stock-gb', twentyAllUp));
    await renderApp(<Predictions />, { path: '/predictions?model=stock-gb' });
    expect(await screen.findByText('All 20 guesses shown point up for this period.')).toBeInTheDocument();
    expect(screen.queryByText(/separate signals/)).toBeNull();
  });

  it('shows first 50 guesses per column over 100, expands/collapses, leaves <=100 unchanged, opens for hidden selected stock, and counts all for concentration', async () => {
    const user = userEvent.setup();
    const guesses: PredictionLatestGuess[] = [
      ...Array.from({ length: 340 }, (_, i) => guess(`U${String(i + 1).padStart(3, '0')}`, 'UP', 5 - i * 0.01)),
      ...Array.from({ length: 100 }, (_, i) => guess(`D${String(i + 1).padStart(3, '0')}`, 'DOWN', -(5 - i * 0.01))),
    ];
    source.predictionsLatest.mockImplementation(async () => makeLatest('stock-gb', guesses));

    const first = await renderApp(<Predictions />, { path: '/predictions?model=stock-gb' });
    const up = await screen.findByRole('list', { name: 'Going up' });
    const down = screen.getByRole('list', { name: 'Going down' });
    expect(within(up).getAllByRole('listitem')).toHaveLength(50);
    expect(within(down).getAllByRole('listitem')).toHaveLength(100);
    expect(screen.queryByRole('button', { name: 'Show all 100' })).toBeNull();

    const expandBtn = screen.getByRole('button', { name: 'Show all 340' });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(expandBtn);
    expect(expandBtn).toHaveFocus();
    expect(expandBtn).toHaveAttribute('aria-expanded', 'true');
    expect(expandBtn).toHaveAccessibleName('Show fewer');
    expect(within(up).getAllByRole('listitem')).toHaveLength(340);

    await user.click(expandBtn);
    expect(within(up).getAllByRole('listitem')).toHaveLength(50);
    first.unmount();

    // If the selected stock is in the hidden part (>50), that column starts open.
    const selectedOpen = await renderApp(<Predictions />, { path: '/predictions?model=stock-gb&stock=U200' });
    expect(within(await screen.findByRole('list', { name: 'Going up' })).getAllByRole('listitem')).toHaveLength(340);
    expect(screen.getByRole('button', { name: 'Show fewer' })).toHaveAttribute('aria-expanded', 'true');
    selectedOpen.unmount();

    // directionConcentration counts all guesses (not just the first 50).
    const concentrated = [
      ...Array.from({ length: 180 }, (_, i) => guess(`CU${i}`, 'UP', 2 - i * 0.005)),
      ...Array.from({ length: 20 }, (_, i) => guess(`CD${i}`, 'DOWN', -1)),
    ];
    source.predictionsLatest.mockImplementation(async () => makeLatest('stock-gb', concentrated));
    await renderApp(<Predictions />, { path: '/predictions?model=stock-gb' });
    expect(await screen.findByText('180 of the 200 guesses shown point up for this period.')).toBeInTheDocument();
  }, 20_000);

  describe('a US guess of 0.00%', () => {
    const guesses = [
      ...Array.from({ length: 24 }, (_, i) => guess(`Z${i}`, 'UP', 0)),
      ...Array.from({ length: 12 }, (_, i) => guess(`U${i}`, 'UP', 1.2)),
      ...Array.from({ length: 12 }, (_, i) => guess(`D${i}`, 'DOWN', -1.2)),
    ];
    const NOTE = 'For 24 of the 48 stocks the model sees no difference from their usual move. They are in neither list.';

    beforeEach(() => {
      source.me.mockResolvedValue({ username: 'writer', role: 'writer', predictions: true, us_access: true });
      source.predictionsLatest.mockImplementation(async () => makeLatest('pooled-gb', guesses));
    });

    it('is no rise: such stocks are listed apart, folded, and not counted as one direction', async () => {
      const user = userEvent.setup();
      await renderApp(<Predictions />, { path: '/us/predictions' });
      const up = await screen.findByRole('list', { name: 'Going up' });
      expect(within(up).getAllByRole('listitem')).toHaveLength(12);
      expect(screen.queryByText(/guesses shown point/)).toBeNull();
      const note = screen.getByText(NOTE);
      expect(note.closest('details')).not.toHaveAttribute('open');
      await user.click(note);
      const flat = within(screen.getByRole('list', { name: 'No change' })).getAllByRole('listitem');
      expect(flat).toHaveLength(24);
      expect(flat[0]).toHaveTextContent('No change');
      expect(flat[0]).not.toHaveTextContent(/\bUp\b/);
    });

    it('starts unfolded when the chosen stock is one of them', async () => {
      await renderApp(<Predictions />, { path: '/us/predictions?stock=Z3' });
      expect((await screen.findByText(NOTE)).closest('details')).toHaveAttribute('open');
    });

    it('leaves India as it was', async () => {
      await renderApp(<Predictions />, { path: '/predictions' });
      expect(within(await screen.findByRole('list', { name: 'Going up' })).getAllByRole('listitem')).toHaveLength(36);
      expect(screen.queryByText(/no difference from their usual move/)).toBeNull();
      expect(guessWord(guesses[0], 'in')).toBe('Up');
    });

    it('is named the same way wherever one guess is shown', () => {
      const zero = { direction: 'UP', predicted_return_pct: 0 } as const;
      expect(guessWord(zero, 'us')).toBe('No change');
      expect(guessWord({ direction: 'DOWN', predicted_return_pct: -0.01 }, 'us')).toBe('Down');
      expect(formatPreviousGuess({ ...zero, as_of_date: '2026-12-08' } as never, 'us')).toBe('was no change');
      expect(formatPreviousGuess({ ...zero, as_of_date: '2026-12-08' } as never, 'in')).toBe('was up 0.0%');
    });
  });

  describe('Latest guesses search', () => {
    const namedGuess = (symbol: string, name: string, dir: 'UP' | 'DOWN', pct: number): PredictionLatestGuess => ({
      ...guess(symbol, dir, pct),
      name,
    });

    it('matches symbol, company name, and BRK.B for BRK-B on US only', () => {
      const brk = { symbol: 'BRK-B', name: 'Berkshire Hathaway Inc.' };
      expect(matchesGuess(brk, '  brk-b ', 'us')).toBe(true);
      expect(matchesGuess(brk, 'BRK.B', 'us')).toBe(true);
      expect(matchesGuess(brk, 'BRK.', 'us')).toBe(true);
      expect(matchesGuess(brk, 'brk.b', 'us')).toBe(true);
      expect(matchesGuess(brk, 'hathaway', 'us')).toBe(true);
      expect(matchesGuess(brk, 'BRK.B', 'in')).toBe(false);
    });

    it('filters over hidden rows beyond 50, preserves order, handles Show all only over 100, and handles empty/no-match states', async () => {
      const user = userEvent.setup();
      const rows: PredictionLatestGuess[] = [
        ...Array.from({ length: 120 }, (_, i) =>
          namedGuess(
            `UP${String(i + 1).padStart(3, '0')}`,
            i === 115 ? 'Special Hidden Motors' : `Alpha Corp ${i + 1}`,
            'UP',
            5 - i * 0.01,
          ),
        ),
        namedGuess('DOWN1', 'Beta Systems', 'DOWN', -2.1),
      ];
      source.predictionsLatest.mockImplementation(async () => makeLatest('stock-gb', rows));

      await renderApp(<Predictions />, { path: '/predictions?model=stock-gb' });
      const search = await screen.findByRole('searchbox', { name: 'Search guesses' });
      expect(search).toHaveAttribute('placeholder', 'Symbol or company name');
      expect(screen.getByText('120 of the 121 guesses shown point up for this period.')).toBeInTheDocument();

      // Match a hidden row beyond the first 50.
      await user.type(search, 'hidden');
      expect(screen.getByRole('status')).toHaveTextContent('1 of 121 guesses matches');
      const up = screen.getByRole('list', { name: 'Going up' });
      expect(within(up).getAllByRole('listitem')).toHaveLength(1);
      expect(within(up).getByRole('button', { name: 'UP116' })).toBeInTheDocument();
      // Empty column while searching says "No match here.", not "No stocks guessed down."
      expect(screen.getByText('No match here.')).toBeInTheDocument();
      expect(screen.queryByText('No stocks guessed down.')).toBeNull();
      // Concentration note still describes ALL guesses.
      expect(screen.getByText('120 of the 121 guesses shown point up for this period.')).toBeInTheDocument();

      // Clear button resets text and returns focus to the input.
      await user.click(screen.getByRole('button', { name: 'Clear search' }));
      expect(search).toHaveValue('');
      expect(search).toHaveFocus();
      expect(screen.queryByRole('status')).toBeNull();

      // Filtered list still over 100 keeps "Show all N"; <= 100 drops it.
      await user.type(search, 'Alpha');
      expect(screen.getByRole('status')).toHaveTextContent('119 of 121 guesses match');
      expect(screen.getByRole('button', { name: 'Show all 119' })).toBeInTheDocument();
      const firstTwo = within(screen.getByRole('list', { name: 'Going up' }))
        .getAllByRole('button')
        .slice(0, 2)
        .map((b) => b.textContent);
      expect(firstTwo).toEqual(['UP001', 'UP002']);

      await user.click(screen.getByRole('button', { name: 'Clear search' }));
      await user.type(search, 'Beta');
      expect(screen.getByRole('status')).toHaveTextContent('1 of 121 guesses matches');
      expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();

      // Zero matches shows single line instead of two empty columns.
      await user.click(screen.getByRole('button', { name: 'Clear search' }));
      await user.type(search, 'xyz');
      expect(screen.getByRole('status')).toHaveTextContent('0 of 121 guesses match');
      expect(screen.getByText('No guesses match "xyz".')).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Going up' })).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Going down' })).toBeNull();
      expect(screen.getByText('120 of the 121 guesses shown point up for this period.')).toBeInTheDocument();
    });

    it('unfolds US No change group when it has matches, hides it when it has none, and finds BRK.B', async () => {
      const user = userEvent.setup();
      source.me.mockResolvedValue({ username: 'writer', role: 'writer', predictions: true, us_access: true });
      const rows: PredictionLatestGuess[] = [
        namedGuess('BRK-B', 'Berkshire Hathaway Inc.', 'UP', 0),
        namedGuess('FLAT2', 'Flat Co Two', 'DOWN', 0),
        namedGuess('AAPL', 'Apple Inc.', 'UP', 1.5),
      ];
      source.predictionsLatest.mockImplementation(async () => makeLatest('pooled-gb', rows));

      await renderApp(<Predictions />, { path: '/us/predictions' });
      const search = await screen.findByRole('searchbox', { name: 'Search guesses' });
      const summaryText = 'For 2 of the 3 stocks the model sees no difference from their usual move. They are in neither list.';
      expect(screen.getByText(summaryText).closest('details')).not.toHaveAttribute('open');

      await user.type(search, 'BRK.B');
      expect(screen.getByRole('status')).toHaveTextContent('1 of 3 guesses matches');
      const details = screen.getByText(summaryText).closest('details');
      expect(details).toHaveAttribute('open');
      expect(within(screen.getByRole('list', { name: 'No change' })).getByRole('button', { name: 'BRK-B' })).toBeInTheDocument();

      // When only moving stocks match, No change group is hidden.
      await user.click(screen.getByRole('button', { name: 'Clear search' }));
      await user.type(search, 'AAPL');
      expect(screen.getByRole('status')).toHaveTextContent('1 of 3 guesses matches');
      expect(screen.queryByText(summaryText)).toBeNull();

      // Clearing search brings No change group back folded.
      await user.click(screen.getByRole('button', { name: 'Clear search' }));
      expect(screen.getByText(summaryText).closest('details')).not.toHaveAttribute('open');
    });

    it('keeps search text and input focus mounted while changing model/horizon, clears on country switch', async () => {
      const user = userEvent.setup();
      source.me.mockResolvedValue({ username: 'writer', role: 'writer', predictions: true, us_access: true });
      const sampleRows = [
        namedGuess('RELIANCE', 'Reliance Industries', 'UP', 1.4),
        namedGuess('INFY', 'Infosys Ltd', 'DOWN', -0.9),
      ];
      source.predictionsLatest.mockImplementation(async (p) =>
        makeLatest(p?.model ?? 'pooled-gb', sampleRows, (p?.horizon ?? '1D') as '1D' | '3M'),
      );

      function WithSwitch() {
        const nav = useNavigate();
        return (
          <>
            <button type="button" onClick={() => void nav('/us/predictions')}>
              Switch to US
            </button>
            <Predictions />
          </>
        );
      }

      await renderApp(<WithSwitch />, { path: '/predictions' });
      const search = await screen.findByRole('searchbox', { name: 'Search guesses' });
      await user.type(search, 'INFY');
      expect(search).toHaveFocus();

      let resolveNext!: (v: PredictionLatest) => void;
      source.predictionsLatest.mockImplementationOnce(
        () =>
          new Promise<PredictionLatest>((resolve) => {
            resolveNext = resolve;
          }),
      );
      await user.click(screen.getByRole('button', { name: 'Stock-specific' }));
      // Same input element remains mounted with the text while Stock-specific loads.
      expect(screen.getByRole('searchbox', { name: 'Search guesses' })).toBe(search);
      expect(search).toHaveValue('INFY');
      expect(screen.queryByRole('list', { name: 'Going down' })).toBeNull();
      expect(screen.getByRole('heading', { level: 2, name: 'Latest guesses · Stock-specific · 1D' })).toBeInTheDocument();

      // Refocus and verify changing horizon keeps the input mounted and focused while loading.
      search.focus();
      resolveNext(makeLatest('stock-gb', sampleRows, '1D'));
      await screen.findByRole('list', { name: 'Going down' });

      let resolveHorizon!: (v: PredictionLatest) => void;
      source.predictionsLatest.mockImplementationOnce(
        () =>
          new Promise<PredictionLatest>((resolve) => {
            resolveHorizon = resolve;
          }),
      );
      search.focus();
      await user.keyboard('{Enter}');
      await act(async () => {
        screen.getByRole('radio', { name: '3M' }).click();
      });
      expect(screen.getByRole('searchbox', { name: 'Search guesses' })).toBe(search);
      expect(search).toHaveValue('INFY');
      expect(search).toHaveFocus();
      resolveHorizon(makeLatest('stock-gb', sampleRows, '3M'));
      await screen.findByRole('list', { name: 'Going down' });
      expect(search).toHaveValue('INFY');

      // Switching country clears the search text.
      await user.click(screen.getByRole('button', { name: 'Switch to US' }));
      expect(await screen.findByRole('searchbox', { name: 'Search guesses' })).toHaveValue('');
    });
  });
});
