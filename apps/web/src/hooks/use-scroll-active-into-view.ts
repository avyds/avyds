"use client";

import { useEffect, useLayoutEffect, type RefObject } from "react";

// useLayoutEffect warns during server rendering, so fall back to useEffect
// when there is no DOM (Next.js still renders client components on the server).
const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Keeps the active item of a horizontally scrollable tab strip inside the
 * visible area of its scroll container.
 *
 * The correction is instant (never smooth) so it respects reduced-motion
 * preferences and does not animate on first paint or route changes. The
 * scroll delta is derived from `getBoundingClientRect()`, so it works for both
 * LTR and RTL containers regardless of the browser's `scrollLeft` sign
 * convention (modern engines use negative values in RTL, older WebKit counted
 * down from a positive maximum).
 */
export function useScrollActiveIntoView(
  containerRef: RefObject<HTMLElement | null>,
  activeRef: RefObject<HTMLElement | null>,
  activeKey: string,
): void {
  useIsomorphicLayoutEffect(() => {
    const container = containerRef.current;
    const active = activeRef.current;

    if (!container || !active) {
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const activeRect = active.getBoundingClientRect();

    const isFullyVisible =
      activeRect.left >= containerRect.left &&
      activeRect.right <= containerRect.right;

    if (isFullyVisible) {
      return;
    }

    const delta =
      activeRect.left +
      activeRect.width / 2 -
      (containerRect.left + containerRect.width / 2);

    container.scrollLeft += delta;
  }, [containerRef, activeRef, activeKey]);
}
