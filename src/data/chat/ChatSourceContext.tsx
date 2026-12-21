import { createContext, useContext, type ReactNode } from 'react';
import { chatSource } from './source';
import type { ChatSource } from './types';

const ChatSourceContext = createContext<ChatSource>(chatSource);

export function ChatSourceProvider({ source = chatSource, children }: { source?: ChatSource; children: ReactNode }) {
  return <ChatSourceContext.Provider value={source}>{children}</ChatSourceContext.Provider>;
}

export function useChatSource(): ChatSource {
  return useContext(ChatSourceContext);
}
