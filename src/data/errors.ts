import type { CountryId } from '../app/country/country';

// Errors the data layer throws. Nothing is swallowed: every failure reaches the UI as one of these.

/** The user is not signed in (HTTP 401). */
export class AuthError extends Error {
  constructor(message = 'Login required') {
    super(message);
    this.name = 'AuthError';
  }
}

/** The API is unreachable, answered 5xx or answered something unusable. */
export class UnavailableError extends Error {
  readonly status: number | null;
  readonly cause: unknown;

  constructor(message = "Can't reach FinAiMine right now.", status: number | null = null, cause?: unknown) {
    super(message);
    this.name = 'UnavailableError';
    this.status = status;
    this.cause = cause;
  }
}

/** FinAiMine-Data is still loading startup data for a country (HTTP 503 with `code: "data_loading"`). */
export class DataLoadingError extends Error {
  readonly detail: string | null;
  readonly retryAfterMs: number;
  readonly country: CountryId;
  readonly status = 503;

  constructor(detail: string | null, retryAfterMs: number, country: CountryId) {
    super(detail ?? 'Data is loading.');
    this.name = 'DataLoadingError';
    this.detail = detail;
    this.retryAfterMs = retryAfterMs;
    this.country = country;
  }
}

/** The API does not track the requested symbol or code (HTTP 404). */
export class NotFoundError extends Error {
  readonly detail: string;

  constructor(detail: string) {
    super(detail);
    this.name = 'NotFoundError';
    this.detail = detail;
  }
}

/** A saved-state write lost a race (HTTP 409). Carries the stored state so the caller can merge and retry. */
export class ConflictError<T = unknown> extends Error {
  readonly value: T;
  readonly version: number;

  constructor(value: T, version: number) {
    super('Saved state changed elsewhere');
    this.name = 'ConflictError';
    this.value = value;
    this.version = version;
  }
}

/** A saved-state write was refused because the value is too large for the server (HTTP 413). Sending it again cannot work. */
export class TooLargeError extends Error {
  constructor() {
    super('Saved state is too large');
    this.name = 'TooLargeError';
  }
}

/** The chat cannot accept a new turn right now (HTTP 409 already answering, or HTTP 429 queue full). */
export class BusyError extends Error {
  readonly detail: string;
  readonly status: number | null;

  constructor(detail: string, status: number | null = null) {
    super(detail);
    this.name = 'BusyError';
    this.detail = detail;
    this.status = status;
  }
}

/** A user-initiated write was refused with a clear HTTP status (400, 403, 404, 409, 422, 429). */
export class ActionError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ActionError';
    this.status = status;
  }
}

/** The active UI account changed in another tab before a write reached the server (HTTP 412). */
export class AccountChangedError extends Error {
  constructor(message = 'Account changed in another tab.') {
    super(message);
    this.name = 'AccountChangedError';
  }
}

/** A US market request was refused with HTTP 403 because US stocks are not available to this account. */
export class UsAccessDeniedError extends ActionError {
  constructor(message = 'US stocks are not available to this account.') {
    super(message, 403);
    this.name = 'UsAccessDeniedError';
  }
}

export const UNREACHABLE = "FinAiMine can't be reached right now. Try again in a moment.";

/** What to show when saving something failed: the server's own reason when it gave one. */
export const actionErrorMessage = (error: unknown) => (error instanceof ActionError ? error.message : UNREACHABLE);
