// A fund's chart layout (design 8.5). It lives in the same saved `layouts` as a stock's, under a key of its own, so a fund's
// chart and a stock's never share a layout, and a fund never starts from the stock default (candles, a delivery pane).
import type { ChartLayout } from '../../lib/prefs/schema';
import { NIFTY_ID } from './compare';

const FUND_KEY_PREFIX = 'fund:';

/** The key a fund's own layout is saved under in `perSymbol`. A stock's symbol never holds a colon, so the two cannot meet. */
export const fundLayoutKey = (code: string): string => `${FUND_KEY_PREFIX}${code}`;

const FUND_DRAWINGS_PREFIX = 'FUND-';

/**
 * The name a fund's drawings are saved under (`drawings:FUND-<code>`). A fund code is only digits, as can a stock's symbol
 * be, so the bare code would meet a stock's drawings; no stock symbol starts with FUND-, and the key pattern allows it.
 */
export const fundDrawingsOwner = (code: string): string => `${FUND_DRAWINGS_PREFIX}${code}`;

export const isFundLayoutKey = (key: string): boolean => key.startsWith(FUND_KEY_PREFIX);

/**
 * What a fund's chart starts as: an area of the NAV over a year, with the Nifty 50 beside it for reference (on by default,
 * and the user can take it off). Area is the only type a NAV has, and it has no bar size and no indicators of its own.
 */
export const FUND_LAYOUT: ChartLayout = {
  type: 'area',
  range: '1Y',
  interval: 'D',
  indicators: [],
  compare: [NIFTY_ID],
  paneHeights: {},
};
