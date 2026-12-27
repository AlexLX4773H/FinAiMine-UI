// Shared checks that keep personal identifiers out of portfolio names and matching requests.

export const MAX_PORTFOLIO_NAME = 60;
export const ALL_PORTFOLIOS_NAME = 'all portfolios';
export const ACCOUNT_ID_MESSAGE = 'Leave account numbers, PAN and e-mail addresses out of the name.';
export const EMPTY_NAME_MESSAGE = 'Give this portfolio a name.';
export const LONG_NAME_MESSAGE = 'Use 60 characters or fewer.';
export const RESERVED_NAME_MESSAGE = 'That name is reserved. Choose another.';
export const DUPLICATE_NAME_MESSAGE = 'You already have a portfolio with this name.';
export const MAX_SENSIBLE_QUANTITY = 1_000_000_000;

const PAN_PATTERN = /\b[A-Za-z]{5}\d{4}[A-Za-z]\b/;
const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const LONG_DIGITS_PATTERN = /\d{9,}/;
const LABELLED_ID_PATTERN =
  /\b(?:(?:client|demat|dp|bo|folio|account)\s*(?:id|code|no|number)|ucc|pan|demat(?:\s*account)?|folio|aadha?ar|a\/c)(?:\s*[:#=.–—-]\s*|\s+)(?=[A-Za-z0-9/-]*\d)[A-Za-z0-9/-]+|\bholder(?:\s*name)?(?:\s*[:#=.–—-]\s*|\s+)\S+/i;

const ISIN_SHAPE = /^[A-Z]{2}[A-Z0-9]{9}\d$/;
const NSE_EXCHANGE = /^NSE(?:[\s_-]*(?:EQ|EQUITY|CASH|CM))?$/;
const BSE_EXCHANGE = /^BSE(?:[\s_-]*(?:EQ|EQUITY|CASH|CM))?$/;

/**
 * True when text holds something that looks like an account identifier:
 * a PAN (5 letters, 4 digits, 1 letter, any case, as a word), an e-mail address,
 * 9 or more consecutive digits once spaces and hyphens are removed,
 * or a labelled identifier such as "Client ID: AB1234" or "Demat IN12345678".
 */
export function looksLikeAccountId(text: string): boolean {
  if (PAN_PATTERN.test(text) || EMAIL_PATTERN.test(text) || LABELLED_ID_PATTERN.test(text)) return true;
  return LONG_DIGITS_PATTERN.test(text.replace(/[\s-]+/g, ''));
}

const CLIENT_CODE_SYMBOL = /^[A-Z]{1,3}\d{4,}$|^(?=.*[A-Z]).*\d{5,}/;

/** True for a value under "Symbol" that is shaped like a broker's client code (AB1234), which no NSE or BSE symbol is. */
export function looksLikeClientCode(symbol: string): boolean {
  return CLIENT_CODE_SYMBOL.test(symbol.trim().toUpperCase());
}

/** Validates ISO 6166 ISIN shape and Luhn mod-10 check digit. */
export function isValidIsin(raw: string): boolean {
  const isin = raw.trim().toUpperCase();
  if (!ISIN_SHAPE.test(isin)) return false;
  let digits = '';
  for (let i = 0; i < isin.length; i += 1) {
    const code = isin.charCodeAt(i);
    if (code >= 48 && code <= 57) digits += isin[i];
    else digits += String(code - 55);
  }
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = digits.charCodeAt(i) - 48;
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

/** Allows only NSE or BSE (and known equity/cash variants); anything else is dropped. */
export function normaliseExchange(raw: string): 'NSE' | 'BSE' | '' {
  const value = raw.trim().toUpperCase();
  if (NSE_EXCHANGE.test(value)) return 'NSE';
  if (BSE_EXCHANGE.test(value)) return 'BSE';
  return '';
}

export function isSensibleQuantity(quantity: number | null): boolean {
  return quantity !== null && Number.isFinite(quantity) && quantity > 0 && quantity < MAX_SENSIBLE_QUANTITY;
}

export function normalisePortfolioName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/** Returns an error sentence for an invalid portfolio name, or null when the name may be saved. */
export function validatePortfolioName(raw: string, takenNames: readonly string[]): string | null {
  const clean = normalisePortfolioName(raw);
  if (clean === '') return EMPTY_NAME_MESSAGE;
  if (clean.length > MAX_PORTFOLIO_NAME) return LONG_NAME_MESSAGE;
  if (clean.toLowerCase() === ALL_PORTFOLIOS_NAME) return RESERVED_NAME_MESSAGE;
  if (takenNames.some((n) => normalisePortfolioName(n).toLowerCase() === clean.toLowerCase())) {
    return DUPLICATE_NAME_MESSAGE;
  }
  if (looksLikeAccountId(clean)) return ACCOUNT_ID_MESSAGE;
  return null;
}
