import * as Tooltip from '@radix-ui/react-tooltip';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { createQueryClient } from '../data/queries';
import { PrefsProvider } from '../lib/prefs/PrefsProvider';
import { PaletteProvider } from './palette/PaletteContext';

const TOOLTIP_DELAY_MS = 300;

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <PrefsProvider>
        <Tooltip.Provider delayDuration={TOOLTIP_DELAY_MS}>
          <PaletteProvider>{children}</PaletteProvider>
        </Tooltip.Provider>
      </PrefsProvider>
    </QueryClientProvider>
  );
}
