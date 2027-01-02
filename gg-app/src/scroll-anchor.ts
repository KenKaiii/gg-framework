import { viewportScale } from "./motion-geometry";

export interface ScrollAnchor {
  readonly el: Element;
  readonly offset: number;
  readonly passage?: { target: Range | Element; fraction: number; offset: number };
}

// Keep a character in a tall paragraph or the same point on a resizable picture.
function passageAt(
  row: Element,
  hit: Element,
  x: number,
  y: number,
  top: number,
  step: number,
): ScrollAnchor["passage"] {
  const doc = row.ownerDocument;
  const media = hit.closest("img, video, canvas, svg, iframe");
  if (media) {
    const rect = media.getBoundingClientRect();
    if (rect.height > 0)
      return { target: media, fraction: (y - rect.top) / rect.height, offset: y - top };
  }
  const caret = doc.caretPositionFromPoint?.(x, y);
  const legacy = caret ? null : doc.caretRangeFromPoint?.(x, y);
  const node = caret?.offsetNode ?? legacy?.startContainer;
  if (node instanceof Text && node.length && row.contains(node)) {
    const start = Math.min(caret?.offset ?? legacy?.startOffset ?? 0, node.length - 1);
    const range = doc.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + 1);
    const rect = range.getBoundingClientRect();
    if (rect.height > 0 && Math.abs(rect.top - y) < rect.height * 2)
      return { target: range, fraction: 0, offset: rect.top - top };
  }
  const rect = hit.getBoundingClientRect();
  // A paragraph margin can hit the wrapper of an entire reply. Prefer the next visible block.
  if (rect.top < y - step) {
    const below = doc.elementFromPoint?.(x, y + step);
    if (below && below !== hit && row.contains(below)) {
      const next = below.getBoundingClientRect();
      if (next.top >= y - step) return { target: below, fraction: 0, offset: next.top - top };
    }
    if (rect.bottom <= y + step) return { target: hit, fraction: 1, offset: rect.bottom - top };
  }
  if (hit !== row) return { target: hit, fraction: 0, offset: rect.top - top };
}

export function captureAnchor(scroller: HTMLElement): ScrollAnchor | null {
  const bounds = scroller.getBoundingClientRect();
  const scale = viewportScale(scroller, bounds);
  const top = bounds.top + readingInset(scroller) * scale;
  const step = 32 * scale;
  const y = top + step;
  const x = bounds.left + ((parseFloat(getComputedStyle(scroller).paddingLeft) || 0) + 80) * scale;
  const hit = scroller.ownerDocument.elementFromPoint?.(x, y);
  if (hit && hit !== scroller && scroller.contains(hit)) {
    let el = hit;
    while (el.parentElement && el.parentElement !== scroller) el = el.parentElement;
    const rect = el.getBoundingClientRect();
    const passage = rect.top < top ? passageAt(el, hit, x, y, bounds.top, step) : undefined;
    return { el, offset: rect.top - bounds.top, passage };
  }
  // In a gap between rows, skip the sliver of the previous reply under the title.
  const edge = hit === scroller ? y : top;
  for (const el of scroller.children) {
    const rect = el.getBoundingClientRect();
    if (rect.height > 0 && rect.bottom > edge) return { el, offset: rect.top - bounds.top };
  }
  return null;
}

export function restoreAnchor(scroller: HTMLElement, anchor: ScrollAnchor | null): boolean {
  if (!anchor || anchor.el.parentElement !== scroller || !anchor.el.isConnected) return false;
  const bounds = scroller.getBoundingClientRect();
  const { passage } = anchor;
  let delta: number | undefined;
  if (passage) {
    const { target, offset, fraction } = passage;
    if (target instanceof Range ? !target.collapsed : anchor.el.contains(target)) {
      const rect = target.getBoundingClientRect();
      if (rect.height > 0) delta = rect.top + rect.height * fraction - bounds.top - offset;
    }
  }
  delta ??= anchor.el.getBoundingClientRect().top - bounds.top - anchor.offset;
  if (Math.abs(delta) < 0.5) return false;
  scroller.scrollTop += delta / viewportScale(scroller, bounds);
  return true;
}

export interface ReaderPlace {
  remember: () => void;
  hold: () => boolean;
}

// Never resample a held position: WebKit rounds each scroll to whole pixels.
export function createReaderPlace(scroller: HTMLElement): ReaderPlace {
  let anchor = captureAnchor(scroller);
  let heldTop: number | null = null;
  return {
    remember() {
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
