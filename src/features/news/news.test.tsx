import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsItem, NewsResponse, NewsSummary, SentimentLabel, StocksResponse } from '../../data/contract';
import { createSampleSource } from '../../data/sample/generate';
import News from '../../pages/News';
import { renderApp, setWidth } from '../../test/harness';
import { parseNewsQuery, toApiQuery, toNewsSearch, type NewsView } from './query';

const source = vi.hoisted(() => ({ news: vi.fn(), stocks: vi.fn() }));
vi.mock('../../data/source', () => ({ dataSource: source, dataSourceFor: () => source, useDataSource: () => source }));

const watched = vi.hoisted(() => ({
  items: [] as Array<{ kind: 'stock' | 'fund'; id: string }>,
  status: 'ready' as 'loading' | 'ready' | 'saving' | 'error',
}));
vi.mock('../watchlist/useWatchlist', () => ({
  useWatchlist: () => ({ items: watched.items, status: watched.status, has: () => false, add: vi.fn(), remove: vi.fn(), move: vi.fn() }),
}));

const sampleStocks: StocksResponse = await createSampleSource().stocks();

function article(patch: Partial<NewsItem> & { id: string }): NewsItem {
  return {
    published_at_ist: '2026-12-09T18:42:00+05:30',
    source: 'Moneycontrol',
    headline: `Headline ${patch.id}`,
    url: `https://news.example/${patch.id}`,
    snippet: `Snippet ${patch.id}`,
    symbols: ['RELIANCE'],
    sentiment_label: 'bullish',
    sentiment_compound: 0.62,
    ...patch,
  };
}

const SUMMARY: NewsSummary = {
  total: 42,
  bullish: 23,
  bearish: 6,
  neutral: 13,
  daily_14: Array.from({ length: 14 }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 26 + i)).toISOString().slice(0, 10), bullish: i, bearish: 1, neutral: 2 })),
  most_covered: [
    { symbol: 'RELIANCE', count: 9 },
    { symbol: 'INFY', count: 5 },
  ],
  sources: ['Economic Times', 'Moneycontrol'],
};

function page(items: NewsItem[], next: string | null = null, summary: Partial<NewsSummary> = {}): NewsResponse {
  return { as_of: '2026-12-09', source: 'sample', items, next_cursor: next, summary: { ...SUMMARY, ...summary } };
}

function serve(response: NewsResponse | ((q: unknown) => NewsResponse)) {
  source.news.mockReset().mockImplementation(async (q: unknown) => (typeof response === 'function' ? response(q) : response));
  source.stocks.mockReset().mockResolvedValue(sampleStocks);
}

function Where() {
  const location = useLocation();
  const type = useNavigationType();
  return (
    <output data-testid="where" data-type={type}>
      {location.pathname + location.search}
    </output>
  );
}

async function mount(path = '/news') {
  const view = await renderApp(
    <>
      <Where />
      <Routes>
        <Route path="/news" element={<News />} />
        <Route path="/stocks" element={<p>stocks page</p>} />
        <Route path="/stocks/:symbol" element={<p>stock page</p>} />
      </Routes>
    </>,
    { path },
  );
  return { ...view, user: userEvent.setup() };
}

const url = () => screen.getByTestId('where').textContent;
const lastCall = () => source.news.mock.calls[source.news.mock.calls.length - 1][0] as Record<string, unknown>;
const articles = () => Array.from(document.querySelectorAll<HTMLElement>('li[data-article]'));

beforeEach(() => {
  setWidth(1500);
  watched.items = [];
  watched.status = 'ready';
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the address', () => {
  const view = (patch: Partial<NewsView> = {}): NewsView => ({ symbols: [], days: 7, mine: false, ...patch });

  it('query roundtrip', () => {
    const search = '?symbols=RELIANCE,INFY&sentiment=bullish&source=Economic%20Times&days=30';
    const parsed = parseNewsQuery(search);
    expect(parsed).toEqual({ symbols: ['RELIANCE', 'INFY'], sentiment: 'bullish', source: 'Economic Times', days: 30, mine: false });
    expect(toNewsSearch(parsed)).toBe(search);
    expect(parseNewsQuery(toNewsSearch(parsed))).toEqual(parsed);

    const mine = view({ mine: true, sentiment: 'bearish' });
    expect(toNewsSearch(mine)).toBe('?sentiment=bearish&mine=1');
    expect(parseNewsQuery(toNewsSearch(mine))).toEqual(mine);

    // A symbol with an ampersand survives the trip.
    const mm = view({ symbols: ['M&M', 'BAJAJ-AUTO'] });
    expect(toNewsSearch(mm)).toBe('?symbols=M%26M,BAJAJ-AUTO');
    expect(parseNewsQuery(toNewsSearch(mm))).toEqual(mm);

    // The defaults are not written, and the empty address means the defaults.
    expect(toNewsSearch(view())).toBe('');
    expect(parseNewsQuery('')).toEqual(view());
  });

  it('reads a bad address as the defaults and never throws', () => {
    const parsed = parseNewsQuery('?symbols=,,<script>,reliance,RELIANCE,%E0%A4%A&sentiment=wild&days=9&mine=banana&source=');
    expect(parsed).toEqual({ symbols: ['RELIANCE'], days: 7, mine: false });
    expect(parseNewsQuery('?days=30&days=7')).toEqual(view({ days: 30 }));
    expect(() => parseNewsQuery('?%&=&&symbols=%')).not.toThrow();
    expect(parseNewsQuery('?source=' + 'x'.repeat(500)).source).toBeUndefined();
    expect(parseNewsQuery('?symbols=' + Array.from({ length: 80 }, (_, i) => `S${i}`).join(',')).symbols).toHaveLength(50);
  });

  it('keeps my watchlist and a hand-picked stock apart: mine wins', () => {
    expect(parseNewsQuery('?symbols=INFY&mine=1')).toEqual(view({ mine: true }));
  });

  it('asks for the watchlist stocks, sorted, and never sends an empty list', () => {
    expect(toApiQuery(view({ mine: true }), '2026-12-17', ['TCS', 'INFY'])).toEqual({ symbols: ['INFY', 'TCS'], limit: 30 });
    expect(toApiQuery(view(), '2026-12-17', [])).toEqual({ limit: 30 });
    expect(toApiQuery(view({ days: 30, sentiment: 'neutral', source: 'X', symbols: ['INFY'] }), '2026-12-17', [])).toEqual({
      symbols: ['INFY'],
      sentiment: 'neutral',
      source: 'X',
      from: '2026-11-18',
      limit: 30,
    });
  });
});

describe('the feed', () => {
  it('groups by IST day whatever zone the browser is in', async () => {
    // The machine is west of IST, where these instants are still the 9th: only an IST-aware grouping can get this right.
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(new Date('2026-12-10T03:00:00Z').getDate()).toBe(9);
    serve(
      page([
        article({ id: 'a', published_at_ist: '2026-12-10T00:00:01+05:30', headline: 'just after midnight' }),
        article({ id: 'b', published_at_ist: '2026-12-09T18:31:00Z', headline: 'utc, after midnight there' }),
        article({ id: 'c', published_at_ist: '2026-12-09T23:59:59+05:30', headline: 'just before midnight' }),
        article({ id: 'd', published_at_ist: '2026-12-09T18:29:59Z', headline: 'utc, before midnight there' }),
      ]),
    );
    await mount();
    const feed = screen.getByRole('region', { name: 'News feed' });
    const days = within(feed).getAllByRole('heading', { level: 2 });
    expect(days.map((h) => h.textContent)).toEqual(['Thursday 10 December', 'Wednesday 9 December']);
    const groups = within(feed).getAllByRole('region');
    expect(within(groups[0]).getAllByRole('listitem').filter((li) => li.hasAttribute('data-article')).map((li) => within(li).getByText(/^\d\d:\d\d$/).textContent)).toEqual(['00:00', '00:01']);
    expect(within(groups[1]).getAllByRole('listitem').filter((li) => li.hasAttribute('data-article')).map((li) => within(li).getByText(/^\d\d:\d\d$/).textContent)).toEqual(['23:59', '23:59']);
    expect(within(groups[0]).getByText('just after midnight')).toBeInTheDocument();
    expect(within(groups[0]).getByText('utc, after midnight there')).toBeInTheDocument();
    expect(within(groups[1]).getByText('just before midnight')).toBeInTheDocument();
  });

  it('puts an article with no usable time at the end, under its own heading', async () => {
    serve(page([article({ id: 'a' }), article({ id: 'b', published_at_ist: 'yesterday', headline: 'no time' })]));
    await mount();
    const heads = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(heads.slice(0, 3)).toEqual(['Wednesday 9 December', 'Date not available', 'This selection']);
  });

  it('external link has noopener noreferrer', async () => {
    serve(page([article({ id: 'a', headline: 'Reliance Retail to add 400 stores' })]));
    await mount();
    const link = screen.getByRole('link', { name: /Reliance Retail to add 400 stores/ });
    expect(link).toHaveAccessibleName('Reliance Retail to add 400 stores (opens in a new tab)');
    expect(link).toHaveAttribute('href', 'https://news.example/a');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('links only web addresses and shows any other headline as text', async () => {
    serve(
      page([
        article({ id: 'js', url: 'javascript:alert(1)', headline: 'script one' }),
        article({ id: 'data', url: 'data:text/html,<b>x</b>', headline: 'data one' }),
        article({ id: 'file', url: 'file:///etc/passwd', headline: 'file one' }),
        article({ id: 'blank', url: '', headline: 'blank one' }),
        article({ id: 'upper', url: 'HTTPS://news.example/upper', headline: 'upper one' }),
      ]),
    );
    await mount();
    for (const name of ['script one', 'data one', 'file one', 'blank one']) {
      expect(screen.getByText(name)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: new RegExp(name) })).toBeNull();
    }
    expect(screen.getByRole('link', { name: /upper one/ })).toBeInTheDocument();
  });

  it('shows a headline and snippet as text, even with markup in them', async () => {
    serve(page([article({ id: 'a', headline: 'Profit <b>jumps</b> 5 < 6', snippet: 'See <img src=x onerror=alert(1)> here' })]));
    const { container } = await mount();
    expect(screen.getByRole('link', { name: /Profit <b>jumps<\/b> 5 < 6/ })).toBeInTheDocument();
    expect(screen.getByText('See <img src=x onerror=alert(1)> here')).toBeInTheDocument();
    expect(container.querySelector('b, img')).toBeNull();
  });

  it('article with two symbols shows both chips', async () => {
    serve(page([article({ id: 'a', symbols: ['HDFCBANK', 'ICICIBANK'] })]));
    await mount();
    const item = articles()[0];
    const chips = within(item).getAllByRole('link', { name: /^(HDFCBANK|ICICIBANK)$/ });
    expect(chips.map((c) => c.getAttribute('href'))).toEqual(['/stocks/HDFCBANK', '/stocks/ICICIBANK']);
  });

  it('shows a news item with no stock without chips', async () => {
    serve(page([article({ id: 'a', symbols: [] })]));
    await mount();
    expect(within(articles()[0]).queryAllByRole('link', { name: /^[A-Z&-]+$/ })).toHaveLength(0);
  });

  it('shows the sentiment as a glyph and a word, and the score signed', async () => {
    serve(
      page([
        article({ id: 'u', sentiment_label: 'bullish', sentiment_compound: 0.62 }),
        article({ id: 'd', sentiment_label: 'bearish', sentiment_compound: -0.41 }),
        article({ id: 'n', sentiment_label: 'neutral', sentiment_compound: 0 }),
      ]),
    );
    await mount();
    const [up, down, flat] = articles();
    expect(within(up).getByText('Bullish')).toBeInTheDocument();
    expect(up.textContent).toContain('\u25B2');
    expect(within(up).getByText('+0.62')).toBeInTheDocument();
    expect(within(down).getByText('Bearish')).toBeInTheDocument();
    expect(down.textContent).toContain('\u25BC');
    expect(within(down).getByText('\u22120.41')).toBeInTheDocument();
    expect(within(flat).getByText('Neutral')).toBeInTheDocument();
  });

  it('null sentiment label shows no badge', async () => {
    serve(page([article({ id: 'a', sentiment_label: null, sentiment_compound: null })]));
    await mount();
    const item = articles()[0];
    expect(within(item).queryByText(/^(Bullish|Bearish|Neutral)$/)).toBeNull();
    expect(item.querySelector('[data-label]')).toBeNull();
    // The missing score is a dash with its reason, not a zero.
    expect(within(item).getByText(/Not available: .*scored/i)).toBeInTheDocument();
    expect(within(item).queryByText('0.00')).toBeNull();
  });

  it('load more appends next page', async () => {
    const first = page([article({ id: 'a1' }), article({ id: 'a2' })], 'cursor-1');
    const second = page([article({ id: 'b1', published_at_ist: '2026-12-08T10:00:00+05:30' })], null);
    serve((q) => ((q as { cursor?: string }).cursor === 'cursor-1' ? second : first));
    const { user } = await mount();
    expect(articles()).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(articles()).toHaveLength(3));
    expect(lastCall()).toMatchObject({ cursor: 'cursor-1' });
    expect(within(articles()[2]).getByText('Headline b1')).toBeInTheDocument();
    // The earlier ones are still there, and the new day has its own heading.
    expect(screen.getByRole('heading', { level: 2, name: 'Tuesday 8 December' })).toBeInTheDocument();

    // No more pages: the button is replaced by a note, and the focus has moved to the first new item.
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(screen.getByText("That's every article for these filters.")).toBeInTheDocument();
    expect(articles()[2]).toHaveFocus();
    expect(screen.getByRole('status', { name: 'Feed updates' })).toHaveTextContent('1 more article loaded. 3 shown.');
  });

  it('keeps the button while there is another page, and focus on the first new article', async () => {
    const pages: Record<string, NewsResponse> = {
      first: page([article({ id: 'a1' })], 'c1'),
      c1: page([article({ id: 'b1' }), article({ id: 'b2' })], 'c2'),
      c2: page([article({ id: 'c1' })], null),
    };
    serve((q) => pages[(q as { cursor?: string }).cursor ?? 'first']);
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(articles()).toHaveLength(3));
    expect(articles()[1]).toHaveFocus();
    expect(screen.getByRole('status', { name: 'Feed updates' })).toHaveTextContent('2 more articles loaded. 3 shown.');
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();
    expect(screen.queryByText("That's every article for these filters.")).toBeNull();
  });

  it('shows the error with Try again when the first page fails, and recovers', async () => {
    source.news.mockReset().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(page([article({ id: 'a' })]));
    source.stocks.mockReset().mockResolvedValue(sampleStocks);
    const { user } = await mount();
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach FinAiMine right now. Nothing is shown rather than old numbers.");
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(articles()).toHaveLength(1));
  });

  it('keeps what is shown and offers Try again when the next page fails', async () => {
    source.news
      .mockReset()
      .mockResolvedValueOnce(page([article({ id: 'a1' })], 'c1'))
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(page([article({ id: 'b1' })]));
    source.stocks.mockReset().mockResolvedValue(sampleStocks);
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(articles()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(articles()).toHaveLength(2));
  });

  it('moves focus to Try again when the next page fails, and says nothing was loaded', async () => {
    source.news
      .mockReset()
      .mockResolvedValueOnce(page([article({ id: 'a1' })], 'c1'))
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(page([article({ id: 'b1' }), article({ id: 'b2' })]));
    source.stocks.mockReset().mockResolvedValue(sampleStocks);
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    const retry = await screen.findByRole('button', { name: 'Try again' });
    await waitFor(() => expect(retry).toHaveFocus());
    expect(screen.getByRole('status', { name: 'Feed updates' })).toHaveTextContent('');

    // Trying again is a fresh "Load more": focus goes to the first article it brings in.
    await user.click(retry);
    await waitFor(() => expect(articles()).toHaveLength(3));
    expect(articles()[1]).toHaveFocus();
    expect(screen.getByRole('status', { name: 'Feed updates' })).toHaveTextContent('2 more articles loaded. 3 shown.');
  });

  it('does not carry a failed "Load more" over to a later read that adds articles', async () => {
    source.news
      .mockReset()
      .mockResolvedValueOnce(page([article({ id: 'a1' })], 'c1'))
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue(page([article({ id: 'a1' }), article({ id: 'z9' })]));
    source.stocks.mockReset().mockResolvedValue(sampleStocks);
    const { user, client } = await mount();
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByRole('button', { name: 'Try again' });
    // Something else re-reads the news (a refocus, an invalidation) and it now has two articles.
    await act(async () => {
      await client.refetchQueries({ queryKey: ['in', 'news'] });
    });
    await waitFor(() => expect(articles()).toHaveLength(2));
    expect(articles()[1]).not.toHaveFocus();
    expect(screen.getByRole('status', { name: 'Feed updates' })).toHaveTextContent('');
  });

  it('asks for the news of a stock from the address, as Markets and the stock page link to it', async () => {
    serve(page([article({ id: 'a' })]));
    await mount('/news?symbols=RELIANCE');
    expect(lastCall()).toMatchObject({ symbols: ['RELIANCE'] });
    expect(screen.getByRole('button', { name: 'Remove RELIANCE' })).toBeInTheDocument();
  });
});

describe('the summary', () => {
  it('describes the whole filtered set from the API, not the pages loaded so far', async () => {
    serve(page([article({ id: 'a1' }), article({ id: 'a2' })], 'more'));
    await mount();
    const summary = screen.getByRole('region', { name: 'This selection' });
    expect(articles()).toHaveLength(2);
    expect(within(summary).getByText('42 articles')).toBeInTheDocument();
    expect(within(summary).getByText('23 bullish · 6 bearish · 13 neutral')).toBeInTheDocument();
    expect(within(summary).queryByText(/loaded/i)).toBeNull();
    expect(within(summary).getByRole('link', { name: 'RELIANCE' })).toHaveAttribute('href', '/news?symbols=RELIANCE');
    expect(within(summary).getByText('(9)')).toBeInTheDocument();
    expect(within(summary).getByText("Last 14 days. The date range doesn't apply.")).toBeInTheDocument();
    expect(within(summary).getByRole('table', { name: 'News sentiment by day' })).toBeInTheDocument();
  });

  it('says how many are not scored when the three counts fall short of the total', async () => {
    serve(page([article({ id: 'a1' })], null, { total: 50 }));
    await mount();
    expect(within(screen.getByRole('region', { name: 'This selection' })).getByText('8 not scored')).toBeInTheDocument();
  });

  it('explains how sentiment is scored', async () => {
    serve(page([article({ id: 'a1' })]));
    const { user } = await mount();
    const summary = screen.getByRole('region', { name: 'This selection' });
    expect(within(summary).getByText('Each article is scored automatically from its text, so a score can be wrong.')).toBeInTheDocument();
    await user.click(within(summary).getByRole('button', { name: 'How sentiment is scored' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(/scores the text/i);
  });

  it('folds to one line on a phone, with the count in it, and opens on a tap', async () => {
    setWidth(390);
    serve(page([article({ id: 'a1' })]));
    const { user } = await mount();
    const summary = screen.getByRole('region', { name: 'This selection' });
    const fold = summary.querySelector('details');
    expect(fold).not.toBeNull();
    expect(fold).not.toHaveAttribute('open');
    expect(within(summary).getByText('42 articles')).toBeInTheDocument();
    await user.click(within(summary).getByText('42 articles'));
    expect(fold).toHaveAttribute('open');
    expect(within(summary).getByText('23 bullish · 6 bearish · 13 neutral')).toBeInTheDocument();
  });

  it('reads one article in the singular', async () => {
    serve(page([article({ id: 'a1' })], null, { total: 1, bullish: 1, bearish: 0, neutral: 0 }));
    await mount();
    expect(screen.getByText('1 article')).toBeInTheDocument();
  });
});

describe('the filters', () => {
  it('push history for a chip, a select, the range and the watchlist toggle; replace nothing while typing', async () => {
    serve(page([article({ id: 'a' })]));
    const { user } = await mount('/news?symbols=RELIANCE');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Sentiment' }), 'bearish');
    expect(url()).toBe('/news?symbols=RELIANCE&sentiment=bearish');
    expect(screen.getByTestId('where')).toHaveAttribute('data-type', 'PUSH');
    expect(lastCall()).toMatchObject({ symbols: ['RELIANCE'], sentiment: 'bearish' });

    await user.selectOptions(screen.getByRole('combobox', { name: 'Source' }), 'Economic Times');
    expect(url()).toBe('/news?symbols=RELIANCE&sentiment=bearish&source=Economic%20Times');

    await user.click(screen.getByRole('radio', { name: 'Last 30 days' }));
    expect(url()).toBe('/news?symbols=RELIANCE&sentiment=bearish&source=Economic%20Times&days=30');
    expect(screen.getByTestId('where')).toHaveAttribute('data-type', 'PUSH');

    await user.click(screen.getByRole('button', { name: 'Remove RELIANCE' }));
    expect(url()).toBe('/news?sentiment=bearish&source=Economic%20Times&days=30');
  });

  it('adds a stock by symbol, and says so when FinAiMine does not track it', async () => {
    serve(page([article({ id: 'a' })]));
    const { user } = await mount('/news?symbols=RELIANCE');
    await user.click(screen.getByRole('button', { name: 'Add stock' }));
    const box = screen.getByRole('combobox', { name: 'Stock symbol' });
    expect(box).toHaveFocus();

    // Typing alone never touches the address.
    await user.type(box, 'xyz');
    expect(url()).toBe('/news?symbols=RELIANCE');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent("FinAiMine doesn't track XYZ. It tracks the Nifty 50.");
    expect(url()).toBe('/news?symbols=RELIANCE');

    await user.clear(box);
    await user.type(box, 'infy{Enter}');
    expect(url()).toBe('/news?symbols=RELIANCE,INFY');
    expect(screen.getByRole('button', { name: 'Remove INFY' })).toBeInTheDocument();
    expect(lastCall()).toMatchObject({ symbols: ['RELIANCE', 'INFY'] });
  });

  it('never lists more stock chips than the page can hold on a phone: they wrap', async () => {
    serve(page([article({ id: 'a' })]));
    await mount('/news?symbols=' + sampleStocks.stocks.slice(0, 12).map((s) => s.symbol).join(','));
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(12);
  });

  it('offers the sources the summary lists, and keeps a source the list lacks', async () => {
    serve(page([article({ id: 'a' })]));
    await mount('/news?source=Old%20Wire');
    const select = screen.getByRole('combobox', { name: 'Source' });
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['All', 'Economic Times', 'Moneycontrol', 'Old Wire']);
    expect(select).toHaveValue('Old Wire');
  });

  it('sends the dates of the last 30 days, counted in IST', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-17T20:00:00Z'));
    serve(page([article({ id: 'a' })]));
    await mount('/news?days=30');
    expect(lastCall()).toMatchObject({ from: '2026-11-19' });
  });
});

describe('only my watchlist', () => {
  it('asks for the stocks on the watchlist, and not its funds', async () => {
    watched.items = [
      { kind: 'stock', id: 'TCS' },
      { kind: 'fund', id: '120503' },
      { kind: 'stock', id: 'INFY' },
    ];
    serve(page([article({ id: 'a' })]));
    const { user } = await mount();
    await user.click(screen.getByRole('button', { name: 'Only my watchlist' }));
    expect(url()).toBe('/news?mine=1');
    expect(lastCall()).toMatchObject({ symbols: ['INFY', 'TCS'] });
    expect(screen.getByRole('button', { name: 'Only my watchlist' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('sends no filter at all, and offers a way to add stocks, when the watchlist is empty', async () => {
    serve(page([article({ id: 'a' })]));
    await mount('/news?mine=1');
    expect(source.news).not.toHaveBeenCalled();
    const copy = screen.getByText('Your watchlist is empty. Star any stock or fund to keep it here.');
    expect(copy.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(copy.textContent).not.toMatch(/[\u2606\u2605]/);
    expect(screen.getByRole('link', { name: 'Browse stocks' })).toHaveAttribute('href', '/stocks');
    expect(articles()).toHaveLength(0);
  });

  it('says funds have no news when the watchlist holds only funds', async () => {
    watched.items = [{ kind: 'fund', id: '120503' }];
    serve(page([article({ id: 'a' })]));
    const { user } = await mount('/news?mine=1');
    expect(source.news).not.toHaveBeenCalled();
    expect(screen.getByText(/only funds/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse stocks' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all news' }));
    expect(url()).toBe('/news');
    await waitFor(() => expect(source.news).toHaveBeenCalled());
  });

  it('shows nothing from the unfiltered read once "mine" has nothing to ask about', async () => {
    serve(page([article({ id: 'a', published_at_ist: '2026-12-09T18:42:00+05:30' })]));
    const { user } = await mount('/news');
    expect(screen.getByText('Times in IST · newest 9 Dec, 18:42 IST')).toBeInTheDocument();
    expect(within(screen.getByRole('combobox', { name: 'Source' })).getAllByRole('option')).toHaveLength(3);

    // The same address the unfiltered read used (no symbols), so its cached answer is still there.
    await user.click(screen.getByRole('button', { name: 'Only my watchlist' }));
    expect(screen.getByText(/watchlist is empty/i)).toBeInTheDocument();
    expect(screen.getByText('Times in IST')).toBeInTheDocument();
    expect(screen.queryByText(/newest/)).toBeNull();
    expect(within(screen.getByRole('combobox', { name: 'Source' })).getAllByRole('option')).toHaveLength(1);
    expect(articles()).toHaveLength(0);
    expect(screen.queryByRole('region', { name: 'This selection' })).toBeNull();
  });

  it('asks for nothing while the watchlist is still loading', async () => {
    watched.status = 'loading';
    watched.items = [];
    serve(page([article({ id: 'a' })]));
    await mount('/news?mine=1');
    expect(source.news).not.toHaveBeenCalled();
    expect(screen.queryByText(/watchlist is empty/i)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Browse stocks' })).toBeNull();
  });
});

describe('an empty result', () => {
  it('offers to widen to 30 days and to clear the filters', async () => {
    serve((q) => ((q as { from?: string }).from ? page([article({ id: 'w' })]) : page([], null, { total: 0, bullish: 0, bearish: 0, neutral: 0, most_covered: [] })));
    const { user } = await mount('/news?symbols=RELIANCE&sentiment=bearish');
    expect(screen.getByText('No articles match these filters in the last 7 days.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Widen to 30 days' }));
    expect(url()).toBe('/news?symbols=RELIANCE&sentiment=bearish&days=30');
    expect(screen.getByTestId('where')).toHaveAttribute('data-type', 'PUSH');
    await waitFor(() => expect(articles()).toHaveLength(1));
  });

  it('clears the filters but keeps the range, and offers no widening on 30 days', async () => {
    serve(page([], null, { total: 0, bullish: 0, bearish: 0, neutral: 0, most_covered: [] }));
    const { user } = await mount('/news?symbols=RELIANCE&source=Moneycontrol&days=30');
    expect(screen.getByText('No articles match these filters in the last 30 days.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Widen to 30 days' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(url()).toBe('/news?days=30');
  });

  it('does not talk of filters when there are none, and has nothing to clear', async () => {
    serve(page([], null, { total: 0, bullish: 0, bearish: 0, neutral: 0, most_covered: [] }));
    await mount('/news');
    expect(screen.getByText('No articles in the last 7 days.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Widen to 30 days' })).toBeInTheDocument();
  });
});

describe('the page', () => {
  it('names the page, the zone and the newest article', async () => {
    serve(page([article({ id: 'a', published_at_ist: '2026-12-09T18:42:00+05:30' })]));
    await mount();
    expect(screen.getByRole('heading', { level: 1, name: 'News' })).toBeInTheDocument();
    expect(screen.getByText('Times in IST · newest 9 Dec, 18:42 IST')).toBeInTheDocument();
  });

  it('is calm while loading: a skeleton, and nothing that looks like a result', async () => {
    source.news.mockReset().mockReturnValue(new Promise(() => undefined));
    source.stocks.mockReset().mockResolvedValue(sampleStocks);
    await mount();
    expect(articles()).toHaveLength(0);
    expect(screen.queryByText(/No articles/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('survives every sentiment label the types allow', async () => {
    const labels: SentimentLabel[] = ['bullish', 'bearish', 'neutral'];
    serve(page(labels.map((l, i) => article({ id: `l${i}`, sentiment_label: l }))));
    await mount();
    expect(articles()).toHaveLength(3);
  });
});
