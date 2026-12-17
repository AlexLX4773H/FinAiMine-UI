import * as Tooltip from '@radix-ui/react-tooltip';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { createQueryClient } from '../data/queries';
import { reportSessionExpired } from '../data/session';
import { PrefsProvider } from '../lib/prefs/PrefsProvider';

const TOOLTIP_DELAY_MS = 300;

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <PrefsProvider onAuthError={() => reportSessionExpired(queryClient)}>
        <Tooltip.Provider delayDuration={TOOLTIP_DELAY_MS}>{children}</Tooltip.Provider>
      </PrefsProvider>
    </QueryClientProvider>
  );
}
