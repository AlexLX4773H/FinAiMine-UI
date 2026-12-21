import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type DockTab = 'watchlist' | 'details' | 'news' | 'chats';

/** What a page adds to the dock. The Watchlist tab is always there; Details, News and Chats exist while a page registers them. */
export interface DockSlot {
  details?: ReactNode;
  news?: ReactNode;
  chats?: ReactNode;
  defaultTab?: DockTab;
}

type SetSlot = (slot: DockSlot) => void;

const EMPTY_SLOT: DockSlot = {};

// Two contexts, so a page that registers a slot never re-renders when the slot changes: it only needs the setter.
const DockSlotValueContext = createContext<DockSlot>(EMPTY_SLOT);
const DockSlotSetterContext = createContext<SetSlot | null>(null);

export function DockProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<DockSlot>(EMPTY_SLOT);
  return (
    <DockSlotSetterContext.Provider value={setSlot}>
      <DockSlotValueContext.Provider value={slot}>{children}</DockSlotValueContext.Provider>
    </DockSlotSetterContext.Provider>
  );
}

/** For a page: registers its dock tabs, and removes them when the page unmounts. */
export function useDockSlot(slot: DockSlot): void {
  const setSlot = useContext(DockSlotSetterContext);
  const { details, news, chats, defaultTab } = slot;
  const registered = useMemo<DockSlot>(() => ({ details, news, chats, defaultTab }), [details, news, chats, defaultTab]);

  useEffect(() => {
    if (!setSlot) return;
    setSlot(registered);
    return () => setSlot(EMPTY_SLOT);
  }, [setSlot, registered]);
}

/** For the dock itself: what the current page registered. */
export function useDockSlotValue(): DockSlot {
  return useContext(DockSlotValueContext);
}
