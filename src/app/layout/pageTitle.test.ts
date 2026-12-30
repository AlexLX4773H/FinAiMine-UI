import { describe, expect, it } from 'vitest';
import { pageTitle } from './pageTitle';

describe('pageTitle', () => {
  it('names each page first, then the app', () => {
    expect(pageTitle('/')).toBe('Markets \u00B7 FinAiMine');
    expect(pageTitle('/portfolio')).toBe('My Portfolio \u00B7 FinAiMine');
    expect(pageTitle('/stocks')).toBe('Stocks \u00B7 FinAiMine');
    expect(pageTitle('/funds/')).toBe('Funds \u00B7 FinAiMine');
    expect(pageTitle('/news')).toBe('News \u00B7 FinAiMine');
    expect(pageTitle('/tracking')).toBe('Tracking \u00B7 FinAiMine');
    expect(pageTitle('/assistant')).toBe('Assistant \u00B7 FinAiMine');
    expect(pageTitle('/watchlist')).toBe('Watchlist \u00B7 FinAiMine');
    expect(pageTitle('/profile')).toBe('Account \u00B7 FinAiMine');
  });

  it('names the stock or the fund that is open', () => {
    expect(pageTitle('/stocks/reliance')).toBe('RELIANCE \u00B7 Stocks \u00B7 FinAiMine');
    expect(pageTitle('/stocks/M%26M')).toBe('M&M \u00B7 Stocks \u00B7 FinAiMine');
    expect(pageTitle('/funds/900101')).toBe('Fund 900101 \u00B7 Funds \u00B7 FinAiMine');
  });

  it('names the chat that is open, falling back to Assistant until its title is known', () => {
    expect(pageTitle('/assistant/abc', 'RELIANCE against the Nifty')).toBe(
      'RELIANCE against the Nifty \u00B7 Assistant \u00B7 FinAiMine',
    );
    expect(pageTitle('/assistant/abc')).toBe('Assistant \u00B7 FinAiMine');
    expect(pageTitle('/assistant/abc', null)).toBe('Assistant \u00B7 FinAiMine');
    expect(pageTitle('/assistant/abc/', '  ')).toBe('Assistant \u00B7 FinAiMine');
  });

  it('says so for a page that does not exist, and survives a broken escape', () => {
    expect(pageTitle('/nope')).toBe('Page not found \u00B7 FinAiMine');
    expect(pageTitle('/stocks/100%')).toBe('100% \u00B7 Stocks \u00B7 FinAiMine');
  });

  it('names US routes the same way as India routes', () => {
    expect(pageTitle('/us')).toBe('Markets \u00B7 FinAiMine');
    expect(pageTitle('/us/')).toBe('Markets \u00B7 FinAiMine');
    expect(pageTitle('/us/stocks')).toBe('Stocks \u00B7 FinAiMine');
    expect(pageTitle('/us/stocks/aapl')).toBe('AAPL \u00B7 Stocks \u00B7 FinAiMine');
    expect(pageTitle('/us/assistant/abc', 'AAPL vs S&P 500')).toBe('AAPL vs S&P 500 \u00B7 Assistant \u00B7 FinAiMine');
    expect(pageTitle('/us/news')).toBe('News \u00B7 FinAiMine');
  });
});
