import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { CountryId } from '../country/country';
import { useCountry } from '../country/CountryContext';

export type DockTab = 'watchlist' | 'details' | 'news' | 'chats';

/** What a page adds to the dock. The Watchlist tab is always there; Details, News and Chats exist while a page registers them. */
export interface DockSlot {
  details?: ReactNode;
  news?: ReactNode;
  chats?: ReactNode;
  defaultTab?: DockTab;
}

/** A slot and the country of the page that registered it. */
interface RegisteredSlot {
  country: CountryId | null;
  slot: DockSlot;
}

type SetSlot = (registered: RegisteredSlot) => void;

const EMPTY_SLOT: DockSlot = {};
const NOTHING_REGISTERED: RegisteredSlot = { country: null, slot: EMPTY_SLOT };

// Two contexts, so a page that registers a slot never re-renders when the slot changes: it only needs the setter.
const DockSlotValueContext = createContext<RegisteredSlot>(NOTHING_REGISTERED);
const DockSlotSetterContext = createContext<SetSlot | null>(null);

export function DockProvider({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<RegisteredSlot>(NOTHING_REGISTERED);
  return (
    <DockSlotSetterContext.Provider value={setSlot}>
      <DockSlotValueContext.Provider value={slot}>{children}</DockSlotValueContext.Provider>
    </DockSlotSetterContext.Provider>
  );
}

/** For a page: registers its dock tabs, and removes them when the page unmounts. */
export function useDockSlot(slot: DockSlot): void {
  const setSlot = useContext(DockSlotSetterContext);
  const { id: country } = useCountry();
  const { details, news, chats, defaultTab } = slot;
  const registered = useMemo<DockSlot>(() => ({ details, news, chats, defaultTab }), [details, news, chats, defaultTab]);

  useEffect(() => {
    if (!setSlot) return;
    setSlot({ country, slot: registered });
    return () => setSlot(NOTHING_REGISTERED);
  }, [setSlot, registered, country]);
}

/**
 * For the dock itself: what the current page registered. While the country changes, the old page's slot is still here for
 * one render; it is not handed out, or its rupees would be drawn as dollars.
 */
export function useDockSlotValue(): DockSlot {
  const { id: country } = useCountry();
  const registered = useContext(DockSlotValueContext);
  return registered.country === country ? registered.slot : EMPTY_SLOT;
}
