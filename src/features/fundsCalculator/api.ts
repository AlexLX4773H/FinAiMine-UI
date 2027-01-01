import { ActionError, AuthError, AccountChangedError, UnavailableError } from '../../data/errors';
import {
  assertOk,
  expectedUserHeaders,
  query,
  readDetail,
  readJson,
  sendRequest,
  UI_SESSION_SCOPE_HEADER,
} from '../../data/http';
import type { CalculatorNavRequest, CalculatorNavResponse, CalculatorSearchResponse, CalculatorSource } from './types';

const X_REQUESTED_WITH_HEADER = 'FinAiMine';
const CALCULATOR_REFUSALS = new Set([400, 403, 404, 413, 415, 422, 429]);

function fallbackMessage(status: number): string {
  switch (status) {
    case 403:
      return 'Request refused. Reload the page and try again.';
    case 404:
      return 'That fund code was not found in the AMFI list.';
    case 413:
      return 'Request is too large.';
    case 415:
      return 'Send JSON.';
    case 422:
      return 'Check the selected fund and date range.';
    case 429:
      return 'Too many NAV lookups. Try again in a minute.';
    default:
      return 'Could not load calculator data right now.';
  }
}

export function createCalculatorHttpSource(baseUrl: string, fetchFn: typeof fetch = fetch): CalculatorSource {
  const root = baseUrl.replace(/\/+$/, '');

  return {
    calculatorSearch: async (q: string, limit = 20): Promise<CalculatorSearchResponse> => {
      const path = `/api/funds/calculator/search${query([
        ['q', q.trim()],
        ['limit', limit],
      ])}`;
      const res = await sendRequest(fetchFn, `${root}${path}`, {
        headers: { Accept: 'application/json', [UI_SESSION_SCOPE_HEADER]: 'ui' },
      });
      if (res.status === 401) throw new AuthError();
      if (res.status === 412) throw new AccountChangedError();
      if (CALCULATOR_REFUSALS.has(res.status)) {
        const detail = await readDetail(res);
        throw new ActionError(detail ?? fallbackMessage(res.status), res.status);
      }
      await assertOk(res, { dataLoadingCountry: 'in' });
      const parsed = await readJson<CalculatorSearchResponse>(res);
      if (!parsed || !Array.isArray(parsed.schemes)) {
        throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
      }
      return parsed;
    },

    calculatorNav: async (input: CalculatorNavRequest): Promise<CalculatorNavResponse> => {
      const res = await sendRequest(fetchFn, `${root}/api/funds/calculator/nav`, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': X_REQUESTED_WITH_HEADER,
          [UI_SESSION_SCOPE_HEADER]: 'ui',
          ...expectedUserHeaders(),
        },
        body: JSON.stringify(input),
      });
      if (res.status === 401) throw new AuthError();
      if (res.status === 412) throw new AccountChangedError();
      if (CALCULATOR_REFUSALS.has(res.status)) {
        const detail = await readDetail(res);
        throw new ActionError(detail ?? fallbackMessage(res.status), res.status);
      }
      await assertOk(res, { dataLoadingCountry: 'in' });
      const parsed = await readJson<CalculatorNavResponse>(res);
      if (!parsed || !Array.isArray(parsed.schemes)) {
        throw new UnavailableError('FinAiMine sent an unreadable answer.', res.status);
      }
      return parsed;
    },
  };
}
