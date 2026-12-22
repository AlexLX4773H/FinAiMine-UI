import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** Within this many pixels of the end counts as "at the end". */
const PINNED_WITHIN_PX = 80;

function scrollParent(from: HTMLElement | null): HTMLElement | null {
  for (let node = from?.parentElement ?? null; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return node;
  }
  return null;
}

/**
 * Keeps the end of a growing conversation in view, the way a chat does, until the reader scrolls up to read; scrolling back
 * to the end picks it up again. `turns` changing (a new question) always goes to the end. Instant, never animated.
 */
export function useFollowBottom(ref: RefObject<HTMLElement>, growth: string | number, turns: number): void {
  const pinned = useRef(true);

  useEffect(() => {
    const scroller = scrollParent(ref.current);
    if (!scroller) return undefined;
    const onScroll = () => {
      pinned.current = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < PINNED_WITHIN_PX;
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, [ref]);

  useLayoutEffect(() => {
    pinned.current = true;
  }, [turns]);

  useLayoutEffect(() => {
    if (!pinned.current) return;
    const scroller = scrollParent(ref.current);
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [ref, growth, turns]);
}
