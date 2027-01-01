import type { Country } from '../../app/country/country';
import type { ChatContext } from '../../data/contract';

/** Cut-off stream: the iterator ended with neither `done` nor `error`. */
export const CUT_OFF_MESSAGE = 'The answer was cut off. Try again.';

/** Shown when a finished answer lands while the user is on another page. */
export const ANSWER_READY = 'Answer ready';
export const ANSWER_READY_OPEN = 'Open';

export function answerReadyToast(title: string | null | undefined): string {
  const clean = title?.trim();
  return clean ? `${ANSWER_READY}: ${clean}` : ANSWER_READY;
}

/** Fallback when a 409/429 BusyError has no detail. */
export const BUSY_FALLBACK = 'The assistant is busy. Try again in a minute.';

/** A send that failed for a reason other than auth or busy. */
export const SEND_FAILED = "The answer couldn't start. Try again.";

/** The rows of a running turn (design §9). Phase rows come from the stream's `status` events. */
export const WAITING_FOR_MODEL = 'Sending your question';
export const READING_YOUR_QUESTION = 'Reading your question';
export const WORKING_OUT_NEXT_STEP = 'Working out the next step';
export const LOADING_MODEL = 'Loading the model, about a minute after a pause';
export const WRITING_ANSWER = 'Writing the answer';
/** A queue row once its turn has come. The count is gone by then, so it says only that there was a wait. */
export const WAITED_IN_LINE = 'Waited in line';

const PLURALS = new Intl.PluralRules('en');

export function inLine(ahead: number): string {
  return `In line: ${ahead} ${PLURALS.select(ahead) === 'one' ? 'question' : 'questions'} ahead`;
}

/** The folded steps of a finished turn: `Used 2 tools · 41 s`. */
export function usedTools(count: number, elapsed: string | null): string {
  const used = count === 0 ? 'Used no tools' : `Used ${count} ${PLURALS.select(count) === 'one' ? 'tool' : 'tools'}`;
  return elapsed ? `${used} · ${elapsed}` : used;
}

export const STOPPED = 'Stopped';
export const ADVICE = 'Not financial advice.';
export const CROSS_COUNTRY_DISCLAIMER =
  'Comparing stocks between countries is experimental and can give mixed results.';
export const NO_DATA_USED = 'No FinAiMine data used';
export const SOURCES_LABEL = 'Sources';

const SOURCE_LABELS = new Map<string, string>([['user_state', 'Your watchlist']]);

export function sourceTableLabel(table: string): string {
  return SOURCE_LABELS.get(table) ?? table;
}
export const REASONING = 'Reasoning';
export const TRY_AGAIN = 'Try again';
export const SUGGESTIONS_HEADING = 'Suggested next questions';
/** A stored answer that failed, shown when the chat is reopened. */
export const ANSWER_FAILED = "This answer didn't finish.";

/** The model's state, from `GET /api/chat/status`. */
export const MODEL_OFFLINE = "The assistant's model isn't running. You can ask again once it's back.";
export const MODEL_OFFLINE_SHORT = "The assistant's model isn't running";
export const AI_UNREACHABLE = "Can't reach the AI service right now. You can ask again once it's back.";
export const AI_UNREACHABLE_SHORT = 'AI service is unreachable';
export const DATA_REQUIRED_FOR_CHAT = "Can't verify sign-in while Data is unreachable.";
export const MODEL_ASLEEP = 'The model is asleep, so the next answer takes about a minute longer.';

/** The page. */
export const PAGE_TITLE = 'Assistant';
export const EMPTY_LEAD = 'Start with one of these, or ask your own.';
export const COMPOSER_LABEL = 'Ask the assistant';
export const COMPOSER_PLACEHOLDER = 'Ask about a stock, a fund or the market…';
export const COMPOSER_PLACEHOLDER_US = 'Ask about a stock or the market…';

export function composerPlaceholder(country: Country): string {
  return country.hasFunds ? COMPOSER_PLACEHOLDER : COMPOSER_PLACEHOLDER_US;
}
export const SEND = 'Send';
export const STOP = 'Stop';
export const CHAT_NOT_FOUND = "There's no chat at this address.";
export const NEW_CHAT = 'Start a new chat';
export const CONTEXT_GROUP_LABEL = 'What the assistant may look at';
export const CONTEXT_WATCHLIST = 'About: my watchlist';
export const CONTEXT_FUNDS = 'About: funds';
export const CONTEXT_YOU_ASKED = 'You asked';

export const MAX_QUESTION_CHARS = 4000;
export const COUNTER_FROM_CHARS = 3500;

export function contextStock(symbol: string): string {
  return `About: ${symbol}`;
}

/** The four starting-prompt groups from the platform design §8.7. Each prompt is a button that sends it. */
export const STARTING_PROMPTS: ReadonlyArray<{ label: string; prompt: string }> = [
  { label: 'Stocks', prompt: 'How did RELIANCE do against the Nifty this year?' },
  { label: 'Funds', prompt: "Compare the tracked funds' 3-year returns." },
  { label: 'Learning to invest', prompt: 'What does delivery % tell me?' },
  { label: 'What to watch out for', prompt: 'What are the risks of buying after a big delivery spike?' },
];

export const STARTING_PROMPTS_US: ReadonlyArray<{ label: string; prompt: string }> = [
  { label: 'Stocks', prompt: 'How did AAPL do against the S&P 500 this year?' },
  { label: 'Market', prompt: 'Which stocks gained most this month?' },
  { label: 'Learning to invest', prompt: 'What does RSI tell me?' },
  { label: 'What to watch out for', prompt: 'What are the risks of buying after a sharp rise?' },
];

export function startingPromptsFor(country: Country): ReadonlyArray<{ label: string; prompt: string }> {
  return country.hasFunds ? STARTING_PROMPTS : STARTING_PROMPTS_US;
}

export function contextText(context: ChatContext): string {
  switch (context.kind) {
    case 'stock':
      return contextStock(context.symbol);
    case 'watchlist':
      return CONTEXT_WATCHLIST;
    case 'funds':
      return CONTEXT_FUNDS;
    default: {
      const _exhaustive: never = context;
      return _exhaustive;
    }
  }
}

/** The Chats tab in the dock. */
export const CHATS_TAB = 'Chats';
export const CHATS_CLOSE = 'Close chats';
export const CHATS_EMPTY = 'No chats yet.';
export const CHATS_LOAD_MORE = 'Load more';
export const DAY_TODAY = 'Today';
export const DAY_YESTERDAY = 'Yesterday';
export const DAY_EARLIER = 'Earlier';
export const CHAT_RENAME = 'Rename';
export const CHAT_DELETE = 'Delete';
export const CHAT_DELETE_CONFIRM_ACTION = 'Delete chat';
export const CHAT_CANCEL = 'Cancel';
export const CHAT_TITLE_LABEL = 'Chat title';
export const CHAT_TITLE_SAVE = 'Save';
export const CHAT_TITLE_TOO_LONG = 'Use 80 characters or fewer.';
export const CHAT_RENAME_FAILED = "The chat couldn't be renamed. Try again.";
export const CHAT_DELETE_FAILED = "The chat couldn't be deleted. Try again.";
export const MAX_TITLE_CHARS = 80;

export function chatDeleteConfirm(title: string): string {
  return `Delete "${title}"?`;
}

export function chatActionsLabel(title: string): string {
  return `Actions for ${title}`;
}
