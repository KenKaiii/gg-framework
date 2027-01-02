// Scroll anchoring for the conversation. WebKit has no CSS scroll anchoring,
// so when the window is resized and the text reflows, whatever the reader was
// looking at drifts up or down. This keeps the first visible row where it was.

import { viewportScale } from "./motion-geometry";

export interface ScrollAnchor {
  readonly el: Element;
  /** The row's top, relative to the scroller's top edge, when captured. */
  readonly offset: number;
}

/** The first row still (partly) in view, and where it sits. */
export function captureAnchor(scroller: HTMLElement): ScrollAnchor | null {
  const top = scroller.getBoundingClientRect().top;
  for (const el of Array.from(scroller.children)) {
    const rect = el.getBoundingClientRect();
    if (rect.height > 0 && rect.bottom > top) return { el, offset: rect.top - top };
  }
  return null;
}

/** Scroll so the anchored row is back where it was. Returns whether it moved. */
export function restoreAnchor(scroller: HTMLElement, anchor: ScrollAnchor | null): boolean {
  if (!anchor || !anchor.el.isConnected || anchor.el.parentElement !== scroller) return false;
  const now = anchor.el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  const delta = now - anchor.offset;
  if (Math.abs(delta) < 0.5) return false;
  scroller.scrollTop += delta / viewportScale(scroller, scroller.getBoundingClientRect());
  return true;
}

export interface ReaderPlace {
  /** After a scroll: this is where the reader is now. */
  remember: () => void;
  /** After a reflow: back to where the reader was. Returns whether it scrolled. */
  hold: () => boolean;
}

/**
 * The reader's place, kept until they scroll themselves. A slide reflows the text every frame;
 * reading the place again after each one would add their small errors up.
 */
export function createReaderPlace(scroller: HTMLElement): ReaderPlace {
  let anchor = captureAnchor(scroller);
  let heldTop: number | null = null;
  return {
    remember() {
      // The scroll event of `hold` itself.
      if (scroller.scrollTop === heldTop) return;
      heldTop = null;
      anchor = captureAnchor(scroller);
    },
    hold() {
      if (!anchor?.el.isConnected) anchor = captureAnchor(scroller);
      const moved = restoreAnchor(scroller, anchor);
      heldTop = scroller.scrollTop;
      return moved;
    },
  };
}

export function readingInset(scroller: HTMLElement): number {
  return parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
}

// One reply can have several direct children (step markers, tools and paragraphs).
export function readingRow(scroller: HTMLElement) {
  const inset = readingInset(scroller);
  const bounds = scroller.getBoundingClientRect();
  const scale = viewportScale(scroller, bounds);
  const top = bounds.top + inset * scale;
  let id: string | null = null;
  let part = 0;
  for (const row of scroller.children) {
    if (row.matches(".transcript-new-marker")) continue;
    const next = row.getAttribute("data-row-id");
    if (next && next !== id) {
      id = next;
      part = 0;
    }
    if (!id) continue;
    const rect = row.getBoundingClientRect();
    if (rect.height > 0 && rect.bottom > top)
      return { id: Number(id), part, offset: (rect.top - top) / scale };
    part++;
  }
  return null;
}

export function restoreReadingRow(
  scroller: HTMLElement,
  place: { id: number; part: number; offset: number },
) {
  const first = scroller.querySelector(`:scope > [data-row-id="${place.id}"]`);
  if (!first) return false;
  let el = first;
  for (let i = 0; i < place.part; i++) {
    const next = el.nextElementSibling;
    if (
      !next ||
      (next.hasAttribute("data-row-id") && next.getAttribute("data-row-id") !== String(place.id))
    )
      break;
    el = next;
  }
  restoreAnchor(scroller, {
    el,
    offset:
      (readingInset(scroller) + place.offset) *
      viewportScale(scroller, scroller.getBoundingClientRect()),
  });
  return true;
}
