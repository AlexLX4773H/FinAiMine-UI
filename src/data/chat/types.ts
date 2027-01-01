import type { CountryId } from '../../app/country/country';
import type {
  ChatContext,
  ChatEvent,
  ChatSession,
  ChatSessionDetail,
  ChatSessionsResponse,
  ChatStatus,
} from '../contract';

export interface ChatSource {
  status(): Promise<ChatStatus>;
  listSessions(cursor?: string, market?: CountryId): Promise<ChatSessionsResponse>;
  createSession(context: ChatContext | null, market?: CountryId): Promise<ChatSession>;
  getSession(id: string): Promise<ChatSessionDetail>;
  renameSession(id: string, title: string): Promise<ChatSession>;
  deleteSession(id: string): Promise<void>;
  /** Streams one turn. Rejects before the first event on 401 (AuthError), 404 (NotFoundError), 409/429 (BusyError), 422/other (UnavailableError). */
  send(id: string, text: string, context: ChatContext | null, signal: AbortSignal): AsyncIterable<ChatEvent>;
  /** Requests up to three next-question suggestions for a complete assistant message. */
  suggestions(sessionId: string, messageId: string, signal?: AbortSignal): Promise<string[]>;
}
