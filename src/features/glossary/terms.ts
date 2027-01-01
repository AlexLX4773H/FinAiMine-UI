import { COUNTRIES, type Country } from '../../app/country/country';
import { direction, num } from '../../lib/format';

/** Design section 8.8, in its order. This list is the only place a term is added. */
export const TERM_IDS = [
  'close',
  'day_change',
  'vs_nifty',
  'range_52w',
  'volume',
  'delivery_pct',
  'delivery_spike',
  'rsi_14',
  'sma',
  'ema',
  'golden_cross',
  'macd',
  'bollinger_bands',
  'atr_14',
  'volatility_20d',
  'piotroski',
  'magic_formula',
  'pe',
  'pb',
  'eps',
  'market_cap',
  'dividend_yield',
  'profit_margin',
  'debt_equity',
  'nav',
  'annualised_yield',
  'worst_fall',
  'sentiment_score',
  'model_estimate',
  'baseline',
  'direction_accuracy',
] as const;

export type TermId = (typeof TERM_IDS)[number];

export interface Term {
  /** As it appears on a header or legend, and as the popover's first line. */
  label: string;
  /** One or two plain sentences, under 200 characters. Says what the figure is, never what to do about it. */
  meaning: string;
  /** How to read this particular value. Only where there is a stated threshold or a plain way to put the figure in words. */
  read?: (value: number) => string;
}

/** "Up 1.24% from the previous close." The value is a percent number, as the API sends it. */
function movedFromClose(percent: number): string {
  const size = `${num(Math.abs(percent), 2)}%`;
  const way = direction(percent, 2);
  switch (way) {
    case 'up':
      return `Up ${size} from the previous close.`;
    case 'down':
      return `Down ${size} from the previous close.`;
    case 'flat':
    case 'none':
      return 'Unchanged from the previous close.';
    default: {
      const unreachable: never = way;
      return unreachable;
    }
  }
}

/** The value is the gap in percentage points, as the API sends it. */
function againstNifty(points: number): string {
  const size = `${num(Math.abs(points), 2)} percentage points`;
  const way = direction(points, 2);
  switch (way) {
    case 'up':
      return `Ahead of the Nifty 50 by ${size}.`;
    case 'down':
      return `Behind the Nifty 50 by ${size}.`;
    case 'flat':
    case 'none':
      return 'Level with the Nifty 50.';
    default: {
      const unreachable: never = way;
      return unreachable;
    }
  }
}

function readRsi(value: number): string {
  const shown = num(value, 1);
  // Judge the figure as it is printed, so 70.04 (shown "70.0") never reads "70.0 is above 70".
  const rounded = Number(shown);
  if (rounded > 70) return `${shown} is above 70. The stock has risen fast lately, and some people read that as stretched.`;
  if (rounded < 30) return `${shown} is below 30. The stock has fallen fast lately. Some people call that oversold, meaning it may have dropped too far.`;
  return `${shown} is between 30 and 70, so neither end of the scale.`;
}

export const TERMS: Record<TermId, Term> = {
  close: {
    label: 'Close',
    meaning: 'The price a stock finished the trading day at on the NSE. Day changes and charts are measured from it.',
  },
  day_change: {
    label: 'Day change',
    meaning: "How far the price moved since the previous session's close, in rupees and as a percent.",
    read: movedFromClose,
  },
  vs_nifty: {
    label: 'vs Nifty',
    meaning:
      "The gap between this stock's return and the Nifty 50's over the same period, in percentage points. Above zero means it did better than the index.",
    read: againstNifty,
  },
  range_52w: {
    label: '52-week range',
    meaning: 'The lowest and highest prices of the last 52 weeks, and where the latest close sits between them.',
    read: (value) => `The latest close is ${num(value * 100, 0)}% of the way from the 52-week low to the high.`,
  },
  volume: {
    label: 'Volume',
    meaning: 'How many shares were bought and sold in the session. A bigger number means more trading.',
  },
  delivery_pct: {
    label: 'Delivery %',
    meaning:
      'Of all shares traded in the session, the percent that buyers took delivery of and held, instead of selling again the same day.',
  },
  delivery_spike: {
    label: 'Delivery spike',
    meaning:
      "Delivery % at least 1.5 times its 20-session average. More of the day's trades than usual were held. The price can rise or fall on such a day.",
    read: (ratio) => `Delivery was ${num(ratio, 1)} times its 20-session average.`,
  },
  rsi_14: {
    label: 'RSI 14',
    meaning:
      'Momentum over the last 14 sessions, from 0 to 100. It shows how fast the price has been rising or falling.',
    read: readRsi,
  },
  sma: {
    label: 'SMA',
    meaning:
      'Simple moving average: the average closing price over the last few sessions, drawn as a line. It smooths day-to-day noise so the trend shows.',
  },
  ema: {
    label: 'EMA',
    meaning:
      'Exponential moving average: an average of recent closes that counts the latest sessions more, so it reacts faster than an SMA.',
  },
  golden_cross: {
    label: 'Golden Cross',
    meaning:
      'Two simple moving averages (often 50 and 200 sessions). A golden cross is when the shorter crosses above the longer; a death cross is when it crosses below.',
  },
  macd: {
    label: 'MACD',
    meaning:
      'Compares a fast and a slow moving average of the close. Above zero, recent prices run above the longer trend. Below zero, they run below it.',
  },
  bollinger_bands: {
    label: 'Bollinger Bands',
    meaning: 'A band drawn around the 20-session average price. It widens when the price swings a lot and narrows when it is calm.',
  },
  atr_14: {
    label: 'ATR 14',
    meaning: 'Average true range: how far the price typically moves in a session, in rupees, averaged over 14 sessions. A bigger number means larger daily moves.',
  },
  volatility_20d: {
    label: 'Volatility 20D',
    meaning: 'How much the price has swung over the last 20 sessions, shown as a yearly percent. A higher number means larger swings up and down.',
  },
  piotroski: {
    label: 'Piotroski F-score',
    meaning:
      'A 0 to 9 yearly count of accounting checks on profit, cash flow, debt, liquidity, shares and efficiency. Higher means more checks passed.',
  },
  magic_formula: {
    label: 'Magic Formula',
    meaning:
      'Ranks companies by earnings yield and return on capital together, excluding financials and utilities. The chart shows the share of ranked stocks beaten (0 to 100).',
  },
  pe: {
    label: 'P/E',
    meaning: "Price-to-earnings: the share price divided by the company's profit per share. It shows what buyers pay for each ₹1 of profit.",
  },
  pb: {
    label: 'P/B',
    meaning: "Price-to-book: the share price divided by the company's net worth per share, which is what it owns minus what it owes.",
  },
  eps: {
    label: 'EPS',
    meaning: "Earnings per share: the company's profit divided by its number of shares. It is the profit that belongs to one share, in ₹.",
  },
  market_cap: {
    label: 'Market cap',
    meaning: "The market's price for the whole company: share price times number of shares. One crore is ten million rupees.",
  },
  dividend_yield: {
    label: 'Dividend yield',
    meaning: 'The dividends paid per share as a percent of the share price. Future payouts can differ.',
  },
  profit_margin: {
    label: 'Profit margin',
    meaning: "The part of the company's sales left as profit, as a percent. 12% means ₹12 of profit for every ₹100 of sales.",
  },
  debt_equity: {
    label: 'Debt/equity',
    meaning: "How much the company owes compared with the owners' money in it. Higher means more borrowing. Compare within one industry.",
  },
  nav: {
    label: 'NAV',
    meaning: 'Net asset value: the price of one unit of a mutual fund, worked out each day from the value of everything the fund holds.',
  },
  annualised_yield: {
    label: 'Annualised yield',
    meaning:
      'The steady yearly growth rate that would take the starting value to the ending value over the period. Real years varied. It describes the past only.',
  },
  worst_fall: {
    label: 'Worst fall',
    meaning: 'The biggest drop from a high point to a later low within the period shown, also called drawdown.',
  },
  sentiment_score: {
    label: 'Sentiment score',
    meaning: 'How positive or negative the news about a stock sounds. A program scores the text and averages it over the day, so it can misread tone.',
  },
  model_estimate: {
    label: 'Model estimate',
    meaning:
      "A statistical model's guess at the price move from past market data. It can be wrong, so compare it with always guessing up. Not financial advice.",
  },
  baseline: {
    label: 'Baseline',
    meaning: 'The simple guess the model is compared with: always guessing the price will go up.',
  },
  direction_accuracy: {
    label: 'Direction accuracy',
    meaning:
      "How often the model called the direction right, up or down, compared with always guessing up.",
    read: (value) => `${num(value, 1)}% of its counted guesses got the direction right.`,
  },
};

function againstIndex(indexName: string, locale: string) {
  return (points: number): string => {
    const size = `${num(Math.abs(points), 2, locale)} percentage points`;
    const way = direction(points, 2);
    switch (way) {
      case 'up':
        return `Ahead of the ${indexName} by ${size}.`;
      case 'down':
        return `Behind the ${indexName} by ${size}.`;
      case 'flat':
      case 'none':
        return `Level with the ${indexName}.`;
      default: {
        const unreachable: never = way;
        return unreachable;
      }
    }
  };
}

function movedFromCloseForLocale(locale: string) {
  return (percent: number): string => {
    const size = `${num(Math.abs(percent), 2, locale)}%`;
    const way = direction(percent, 2);
    switch (way) {
      case 'up':
        return `Up ${size} from the previous close.`;
      case 'down':
        return `Down ${size} from the previous close.`;
      case 'flat':
      case 'none':
        return 'Unchanged from the previous close.';
      default: {
        const unreachable: never = way;
        return unreachable;
      }
    }
  };
}

const US_TERMS: Record<TermId, Term> = {
  ...TERMS,
  close: {
    label: 'Close',
    meaning: 'The price a stock finished the trading day at. Day changes and charts are measured from it.',
  },
  day_change: {
    label: 'Day change',
    meaning: "How far the price moved since the previous session's close, in dollars and as a percent.",
    read: movedFromCloseForLocale('en-US'),
  },
  vs_nifty: {
    label: `vs ${COUNTRIES.us.indexShort}`,
    meaning:
      `The gap between this stock's return and the ${COUNTRIES.us.indexName}'s over the same period, in percentage points. Above zero means it did better than the index.`,
    read: againstIndex(COUNTRIES.us.indexName, 'en-US'),
  },
  atr_14: {
    label: 'ATR 14',
    meaning: 'Average true range: how far the price typically moves in a session, in dollars, averaged over 14 sessions. A bigger number means larger daily moves.',
  },
  pe: {
    label: 'P/E',
    meaning: "Price-to-earnings: the share price divided by the company's profit per share. It shows what buyers pay for each $1 of profit.",
  },
  eps: {
    label: 'EPS',
    meaning: "Earnings per share: the company's profit divided by its number of shares. It is the profit that belongs to one share, in $.",
  },
  market_cap: {
    label: 'Market cap',
    meaning: "The market's price for the whole company: share price times number of shares. Shown in millions (M), billions (B) and trillions (T).",
  },
  profit_margin: {
    label: 'Profit margin',
    meaning: "The part of the company's sales left as profit, as a percent. 12% means $12 of profit for every $100 of sales.",
  },
};

/** Returns the glossary terms worded for the given country (India keeps TERMS verbatim). */
export function termsFor(country: Country = COUNTRIES.in): Record<TermId, Term> {
  return country.currency === 'USD' ? US_TERMS : TERMS;
}
