import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../styles/tokens.css';
import { COUNTRIES } from './country';
import { useCountry } from './CountryContext';
import { DATA_NOTICE_TEXT } from '../../components/DataNotice';
import { createSampleSource } from '../../data/sample/generate';
import type { DataSource } from '../../data/types';
import { AppRoutes } from '../routes';
import { makeFake } from '../../test/chartFakes';
import { renderApp, setWidth } from '../../test/harness';
import { seededPrefs } from '../../test/seededPrefs';

const engineCalls = vi.hoisted(() => ({ options: [] as unknown[] }));
vi.mock('../../features/chart/kline', () => ({
  createKlineEngine: (_container: HTMLElement, options?: unknown) => {
    engineCalls.options.push(options);
    return makeFake().engine;
  },
}));

const mockSources = vi.hoisted(() => ({
  us: null as DataSource | null,
  india: null as DataSource | null,
}));

vi.mock('../../data/source', () => ({
  get dataSource(): DataSource {
    return mockSources.india as DataSource;
  },
  dataSourceFor: (country: 'in' | 'us'): DataSource =>
    (country === 'us' ? mockSources.us : mockSources.india) as DataSource,
  useDataSource: (): DataSource => {
    const { id } = useCountry();
    return (id === 'us' ? mockSources.us : mockSources.india) as DataSource;
  },
}));

const ME = () => Promise.resolve({ username: 'alex', role: 'admin' as const, predictions: true, us_access: true });
mockSources.us = { ...createSampleSource(undefined, 'us'), me: ME };
mockSources.india = { ...createSampleSource(undefined, 'in'), me: ME };

// Match whole words (and `delivery` in any form, e.g. `deliverable`, `delivered`, `delivery_pct`).
// `₹` is matched anywhere. ` L` as a unit matches a digit followed by whitespace and `L` at word end.
const FORBIDDEN_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: '₹', regex: /₹/ },
  { label: 'Nifty', regex: /\bNifty\b/i },
  { label: 'NSE', regex: /\bNSE\b/ },
  { label: 'BSE', regex: /\bBSE\b/ },
  { label: 'AMFI', regex: /\bAMFI\b/ },
  { label: 'crore', regex: /\bcrores?\b/i },
  { label: 'Cr', regex: /\bCr\b/ },
  { label: 'lakh', regex: /\blakhs?\b/i },
  { label: 'L unit', regex: /\d\s+L\b/ },
  { label: 'IST', regex: /\bIST\b/ },
  { label: 'rupee', regex: /\brupees?\b/i },
  { label: 'promoter', regex: /\bpromoters?\b/i },
  { label: 'DII', regex: /\bDIIs?\b/ },
  { label: 'FII', regex: /\bFIIs?\b/ },
  { label: 'delivery', regex: /deliver(?:y|ed|ing|able|ables)/i },
];

const UNSEEN_ATTRS = ['title', 'aria-label', 'aria-description', 'alt', 'placeholder'] as const;

export function findForbiddenWords(root: ParentNode, docTitle: string): string[] {
  const hits: string[] = [];
  const check = (where: string, text: string | null | undefined) => {
    if (!text) return;
    for (const { label, regex } of FORBIDDEN_PATTERNS) {
      const m = regex.exec(text);
      if (m) {
        hits.push(`${label} in ${where}: ${JSON.stringify(text.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20))}`);
      }
    }
  };

  check('document.title', docTitle);

  const elements = root.querySelectorAll('*');
  for (const el of elements) {
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
    for (const attr of UNSEEN_ATTRS) {
      check(`@${attr} on <${el.tagName.toLowerCase()}>`, el.getAttribute(attr));
    }
    if (el.getAttribute('role') === 'status' || el.hasAttribute('aria-live')) {
      check(`live region <${el.tagName.toLowerCase()}>`, el.textContent);
    }
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        check(`text in <${el.tagName.toLowerCase()}>`, node.textContent);
      }
    }
  }
  return hits;
}

async function flushTurns(count = 6) {
  for (let i = 0; i < count; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });
  }
}

const NO_FAILURES: readonly never[] = [];

function testController(country: 'in' | 'us' = 'us') {
  const { controller } = seededPrefs(undefined, country === 'us' ? 'AAPL' : 'RELIANCE', country);
  return { ...controller, failures: () => NO_FAILURES };
}

beforeEach(() => {
  setWidth(1440);
  window.sessionStorage.setItem('finaimine:country-visited', '1');
});

describe('US wording guard (forbidden words)', () => {
  it('detects forbidden words in text and unseen attributes (self-check)', () => {
    const div = document.createElement('div');
    div.innerHTML = '<span title="Price in ₹">SPONSORED content</span><input placeholder="NSE symbol" />';
    const hits = findForbiddenWords(div, 'US Page');
    expect(hits.some((h) => h.startsWith('₹'))).toBe(true);
    expect(hits.some((h) => h.startsWith('NSE'))).toBe(true);
    expect(hits.some((h) => /SPONSORED/i.test(h))).toBe(false);
  });

  // Assistant is intentionally excluded here because cross-country Assistant answers belong to Task 6.
  it.each([
    { name: 'Markets', path: '/us', waitText: 'S&P 500' },
    { name: 'Stocks', path: '/us/stocks', waitText: 'AAPL' },
    { name: 'Stock Details + Chart', path: '/us/stocks/AAPL', waitText: 'NYSE / Nasdaq' },
    { name: 'News', path: '/us/news', waitText: 'Times in ET' },
    { name: 'Predictions', path: '/us/predictions', waitText: 'Predictions' },
    { name: 'Tracking', path: '/us/tracking', waitText: 'Tracking' },
    { name: 'Watchlist (mobile)', path: '/us/watchlist', waitText: 'S&P 500', width: 390 },
  ])('finds no forbidden Indian words on US $name page and renders the exact data notice', async ({ path, waitText, width }) => {
    if (width) setWidth(width);
    const controller = testController('us');
    controller.update('us:watchlist', () => ({ items: [{ kind: 'stock', id: 'AAPL' }] }));

    const { unmount } = await renderApp(<AppRoutes />, { path, controller });
    await screen.findAllByText(new RegExp(waitText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    await flushTurns(8);

    // On Stock page, expand Financial performance and Ownership sections so their wording is checked too.
    if (path === '/us/stocks/AAPL') {
      const user = userEvent.setup();
      for (const label of ['Financial performance', 'Ownership']) {
        const btn = screen.queryByRole('button', { name: label });
        if (btn && btn.getAttribute('aria-expanded') === 'false') {
          await user.click(btn);
        }
      }
      await flushTurns(8);
    }

    // Exact data notice at foot of every US page.
    expect(screen.getByText(DATA_NOTICE_TEXT)).toBeInTheDocument();

    const hits = findForbiddenWords(document.body, document.title);
    expect(hits, hits.join('\n')).toEqual([]);
    unmount();
  });

  it('finds no forbidden words in open US Stocks Columns menu and Command Palette', async () => {
    const user = userEvent.setup();
    const controller = testController('us');
    controller.update('us:watchlist', () => ({ items: [{ kind: 'stock', id: 'AAPL' }] }));

    const stocksView = await renderApp(<AppRoutes />, { path: '/us/stocks', controller });
    await screen.findAllByText('AAPL');
    await flushTurns(5);
    await user.click(screen.getByRole('button', { name: 'Columns' }));
    await flushTurns(3);
    const colHits = findForbiddenWords(document.body, document.title);
    expect(colHits, colHits.join('\n')).toEqual([]);
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: /search/i }));
    await flushTurns(3);
    const paletteInput = screen.getByRole('combobox');
    await user.type(paletteInput, 'zzzznothing');
    await flushTurns(8);
    const palHits = findForbiddenWords(document.body, document.title);
    expect(palHits, palHits.join('\n')).toEqual([]);
    await user.keyboard('{Escape}');
    stocksView.unmount();
  }, 15_000);

  it('finds no forbidden words in the open US formula editor', async () => {
    const user = userEvent.setup();
    const controller = testController('us');
    controller.update('us:watchlist', () => ({ items: [{ kind: 'stock', id: 'AAPL' }] }));

    const stockView = await renderApp(<AppRoutes />, { path: '/us/stocks/AAPL', controller });
    await screen.findByText(/NYSE \/ Nasdaq/);
    await flushTurns(5);

    const formulaBtn = screen.getByRole('button', { name: /Formula/i });
    await user.click(formulaBtn);
    await flushTurns(3);
    expect(findForbiddenWords(document.body, document.title)).toEqual([]);
    const exprBox = screen.getByRole('combobox', { name: 'Formula expression' });
    await user.type(exprBox, 'delivery_pct');
    await flushTurns(14);
    expect((await screen.findAllByText("This figure isn't available for US stocks.")).length).toBeGreaterThanOrEqual(1);
    await user.click(screen.getByRole('button', { name: 'Close formula editor' }));
    stockView.unmount();
  }, 15_000);

  it('finds no forbidden words in open US Stock menus, glossary tips and chart table', async () => {
    const user = userEvent.setup();
    const controller = testController('us');
    controller.update('us:watchlist', () => ({ items: [{ kind: 'stock', id: 'AAPL' }] }));

    const stockView = await renderApp(<AppRoutes />, { path: '/us/stocks/AAPL', controller });
    await screen.findByText(/NYSE \/ Nasdaq/);
    await flushTurns(5);

    const vsBtn = screen.getAllByRole('button', { name: /vs S&P 500/i })[0];
    await user.click(vsBtn);
    await flushTurns(3);
    expect(findForbiddenWords(document.body, document.title)).toEqual([]);
    await user.keyboard('{Escape}');

    const indBtn = screen.getByRole('button', { name: /Indicators/i });
    await user.click(indBtn);
    await flushTurns(3);
    const indHits = findForbiddenWords(document.body, document.title);
    expect(indHits, indHits.join('\n')).toEqual([]);
    await user.keyboard('{Escape}');

    const cmpBtn = screen.getByRole('button', { name: /Compare/i });
    await user.click(cmpBtn);
    await flushTurns(3);
    expect(within(document.body).getAllByText(/S&P 500/).length).toBeGreaterThan(0);
    const cmpHits = findForbiddenWords(document.body, document.title);
    expect(cmpHits, cmpHits.join('\n')).toEqual([]);
    await user.keyboard('{Escape}');

    const layoutBtn = screen.queryByRole('button', { name: /Layout/i });
    if (layoutBtn) {
      await user.click(layoutBtn);
      await flushTurns(3);
      const layoutHits = findForbiddenWords(document.body, document.title);
      expect(layoutHits, layoutHits.join('\n')).toEqual([]);
      await user.keyboard('{Escape}');
    }

    const moreBtn = screen.queryByRole('button', { name: /More/i });
    if (moreBtn) {
      await user.click(moreBtn);
      await flushTurns(3);
      const viewTableItem =
        screen.queryByRole('menuitemcheckbox', { name: /View as table/i }) ??
        screen.queryByRole('menuitem', { name: /View as table/i });
      if (viewTableItem) {
        await user.click(viewTableItem);
        await flushTurns(4);
        const tableHits = findForbiddenWords(document.body, document.title);
        expect(tableHits, tableHits.join('\n')).toEqual([]);
      } else {
        await user.keyboard('{Escape}');
      }
    }
    stockView.unmount();
  }, 15_000);

  it('does NOT render the US data notice on India pages', async () => {
    const controller = testController('in');
    const { unmount } = await renderApp(<AppRoutes />, { path: '/', controller });
    await screen.findAllByText('Nifty 50');
    await flushTurns(4);
    expect(screen.queryByText(DATA_NOTICE_TEXT)).toBeNull();
    unmount();
  });

  it('hands the US country profile (en-US, America/New_York, ET) to the chart engine', () => {
    expect(engineCalls.options.length).toBeGreaterThan(0);
    const last = engineCalls.options[engineCalls.options.length - 1] as { country?: typeof COUNTRIES.us };
    expect(last?.country?.locale).toBe('en-US');
    expect(last?.country?.timeZone).toBe('America/New_York');
    expect(last?.country?.timeLabel).toBe('ET');
  });
});
