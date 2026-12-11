/** How the search shortcut is written for this platform: Apple keyboards have ⌘, the rest Ctrl. */
export function searchHint(platform: string): string {
  return /^(Mac|iPhone|iPad|iPod)/i.test(platform) ? '\u2318K' : 'Ctrl K';
}

type NavigatorWithData = Navigator & { userAgentData?: { platform?: string } };

function currentPlatform(): string {
  if (typeof navigator === 'undefined') return '';
  const nav: NavigatorWithData = navigator;
  return nav.userAgentData?.platform ?? nav.platform ?? '';
}

/** Worked out once: the platform does not change while the page is open. */
export const SEARCH_HINT = searchHint(currentPlatform());

/** The modifier key as it is written for this platform. */
export const MOD_KEY = SEARCH_HINT === '\u2318K' ? '\u2318' : 'Ctrl';
