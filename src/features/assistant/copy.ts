/** Cut-off stream: the iterator ended with neither `done` nor `error`. */
export const CUT_OFF_MESSAGE = 'The answer was cut off. Try again.';

/** Shown when a finished answer lands while the user is on another page. */
export const ANSWER_READY = 'Answer ready';
export const ANSWER_READY_OPEN = 'Open';

/** Fallback when a 409/429 BusyError has no detail. */
export const BUSY_FALLBACK = 'The assistant is busy. Try again in a minute.';

/** A send that failed for a reason other than auth or busy. */
export const SEND_FAILED = 'The answer could not start. Try again.';
