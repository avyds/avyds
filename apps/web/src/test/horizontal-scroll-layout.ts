import { vi } from "vitest";

interface HorizontalScrollLayoutOptions {
  /** Width of the scroll container's viewport in px (the tested viewport). */
  containerWidth: number;
  /** Width of one tab item in px. */
  itemWidth?: number;
  /** Gap between tab items in px. */
  gap?: number;
}

const CONTAINER_HEIGHT = 44;
const ITEM_HEIGHT = 36;

/**
 * jsdom performs no layout, so component tests install a minimal RTL
 * horizontal scroll model before rendering:
 *
 * - the scroll container's viewport starts at x = 0;
 * - items are laid out right-to-left from the container's right edge, which
 *   is how the RTL app renders them;
 * - a rect's left edge follows `baseLeft - scrollLeft`, matching what
 *   browsers report for both LTR and RTL scroll containers.
 *
 * The active tab is recognised by `aria-current="page"` (links) or
 * `aria-selected="true"` (tabs). With this model a test can assert that the
 * active tab ends up inside the container after the hook adjusted
 * `scrollLeft` (jsdom stores `scrollLeft` as a plain number).
 */
export function installHorizontalScrollLayout({
  containerWidth,
  itemWidth = 88,
  gap = 4,
}: HorizontalScrollLayoutOptions): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement): DOMRect {
      if (this.classList.contains("overflow-x-auto")) {
        return makeRect(0, containerWidth, CONTAINER_HEIGHT);
      }

      const isActiveItem =
        this.getAttribute("aria-current") === "page" ||
        this.getAttribute("aria-selected") === "true";
      const container = isActiveItem
        ? this.closest<HTMLElement>(".overflow-x-auto")
        : null;

      if (container) {
        const index = itemIndex(this, container);
        const baseLeft =
          containerWidth - (index + 1) * itemWidth - index * gap;

        return makeRect(
          baseLeft - container.scrollLeft,
          itemWidth,
          ITEM_HEIGHT,
        );
      }

      return makeRect(0, 0, 0);
    },
  );
}

/** Whether `inner` is fully contained in `outer` (the acceptance criterion). */
export function isRectWithin(inner: DOMRect, outer: DOMRect): boolean {
  return (
    inner.left >= outer.left &&
    inner.right <= outer.right &&
    inner.top >= outer.top &&
    inner.bottom <= outer.bottom
  );
}

function itemIndex(element: HTMLElement, container: HTMLElement): number {
  const items = Array.from(
    container.querySelectorAll<HTMLElement>('a[href], button[role="tab"]'),
  );
  const index = items.indexOf(element);

  return index === -1 ? 0 : index;
}

function makeRect(left: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: 0,
    left,
    top: 0,
    width,
    height,
    right: left + width,
    bottom: height,
    toJSON: () => ({}),
  } as DOMRect;
}
