// Scroll anchoring for the conversation. WebKit has no CSS scroll anchoring,
// so when the window is resized and the text reflows, whatever the reader was
// looking at drifts up or down. This keeps the first visible row where it was.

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
  scroller.scrollTop += delta;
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
