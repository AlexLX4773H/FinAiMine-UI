import * as Tooltip from '@radix-ui/react-tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { PaletteContext, PaletteProvider, type PaletteApi } from '../app/palette/PaletteContext';
import type { PrefsController } from '../lib/prefs/controller';
import { PrefsContext } from '../lib/prefs/usePref';

/** jsdom has no matchMedia: answer min-width queries for the given window width. */
export function setWidth(width: number) {
  window.matchMedia = vi.fn((query: string) => {
    const min = Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? 0);
    return {
      matches: width >= min,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    } as unknown as MediaQueryList;
  });
}

export interface HarnessOptions {
  path?: string;
  client?: QueryClient;
  controller?: PrefsController | null;
  /** Replaces the palette so a test can see `open` being called. */
  palette?: PaletteApi;
}

/** A query client that never retries, so a failing query reaches its error state at once. */
export function createTestClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

/** Everything the shell's parts need around them: data, saved prefs, tooltips, the palette and a router. */
export function Harness({ children, path = '/', client, controller = null, palette }: HarnessOptions & { children: ReactNode }) {
  const queries = client ?? createTestClient();
  // Inside the router, as in the app: the palette will navigate.
  const withPalette = palette ? (
    <PaletteContext.Provider value={palette}>{children}</PaletteContext.Provider>
  ) : (
    <PaletteProvider>{children}</PaletteProvider>
  );
  return (
    <QueryClientProvider client={queries}>
      <PrefsContext.Provider value={controller}>
        <Tooltip.Provider delayDuration={0}>
          <MemoryRouter initialEntries={[path]}>{withPalette}</MemoryRouter>
        </Tooltip.Provider>
      </PrefsContext.Provider>
    </QueryClientProvider>
  );
}

/** Renders inside `Harness` and lets the first round of queries settle. */
export async function renderApp(ui: ReactNode, options: HarnessOptions = {}) {
  const client = options.client ?? createTestClient();
  let result!: ReturnType<typeof render>;
  await act(async () => {
    result = render(
      <Harness {...options} client={client}>
        {ui}
      </Harness>,
    );
  });
  // react-query hands results to React on a timer, so let a couple of turns pass.
  for (let turn = 0; turn < 2; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  return { ...result, client };
}
