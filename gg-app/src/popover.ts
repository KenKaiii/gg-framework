import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

// Shared behaviour for the app's floating panels (`.pop-panel`) and every
// scrollable menu (`.pop-scroll`). The look lives in App.css under "Popovers".

const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 8;

export type PopoverSide = "above" | "below";

/**
 * Marks a `.pop-scroll` element with `data-more-above` / `data-more-below`
 * while there is more to scroll that way. The scrollbar is hidden, so the CSS
 * fades those edges instead. Updates at most once per frame, straight on the
 * DOM, so scrolling never re-renders React. Also re-checks when the element or
 * its content resizes (rows arriving, filtering).
 */
export function useScrollEdges(ref: RefObject<HTMLElement | null>, active: boolean): () => void {
  const frame = useRef(0);
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const { scrollTop, clientHeight, scrollHeight } = el;
    el.toggleAttribute("data-more-above", scrollTop > 1);
    el.toggleAttribute("data-more-below", scrollTop + clientHeight < scrollHeight - 1);
  }, [ref]);
  const onScroll = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      update();
    });
  }, [update]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) return;
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(onScroll);
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    return () => observer.disconnect();
  });
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  return onScroll;
}

export interface PopoverRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PopoverPlace {
  side: PopoverSide;
  left: number;
  /** Distance from the viewport edge the panel opens toward (top or bottom). */
  edge: number;
  originX: number;
  /** Height left on the chosen side, for the panel's max-height. */
  room: number;
  inlineRoom: number;
}

/** The app's Cmd +/- level: CSS `zoom` on <html> (ZoomController). */
export function appZoom(): number {
  return parseFloat(document.documentElement.style.getPropertyValue("zoom")) || 1;
}

export interface PopoverOptions {
  /** Line the panel up with the trigger's left ("start") or right ("end") edge. */
  align?: "start" | "end";
  /** Re-measure and observe a replacement surface before its first paint. */
  surfaceKey?: string | null;
  /** Sibling triggers switch surfaces on click; an exit snapshot on pointerdown can swallow it. */
  switchTriggers?: string;
}

/**
 * Where a floating panel goes against its trigger. "auto" prefers above and
 * flips below only when the panel doesn't fit above and there is more room
 * below. The panel is clamped into the viewport, with an 8px margin.
 *
 * `anchorRect` and `viewportSize` are viewport pixels, already scaled by the app's
 * `zoom`; the inline position is scaled again, so this places in layout
 * pixels or the panel drifts off its trigger and out of the window.
 */
export function placePopover(
  anchorRect: PopoverRect,
  panel: { width: number; height: number },
  viewportSize: { width: number; height: number },
  {
    side,
    align = "start",
    zoom = 1,
  }: { side: PopoverSide | "auto"; align?: "start" | "end"; zoom?: number },
): PopoverPlace {
  const anchor = {
    left: anchorRect.left / zoom,
    right: anchorRect.right / zoom,
    top: anchorRect.top / zoom,
    bottom: anchorRect.bottom / zoom,
  };
  const viewport = { width: viewportSize.width / zoom, height: viewportSize.height / zoom };
  const roomAbove = anchor.top - ANCHOR_GAP - VIEWPORT_MARGIN;
  const roomBelow = viewport.height - anchor.bottom - ANCHOR_GAP - VIEWPORT_MARGIN;
  const chosen: PopoverSide =
    side !== "auto"
      ? side
      : panel.height <= roomAbove || roomAbove >= roomBelow
        ? "above"
        : "below";
  const wanted = align === "end" ? anchor.right - panel.width : anchor.left;
  const maxLeft = viewport.width - panel.width - VIEWPORT_MARGIN;
  const left = Math.max(VIEWPORT_MARGIN, Math.min(wanted, maxLeft));
  return {
    side: chosen,
    left,
    edge:
      chosen === "below" ? anchor.bottom + ANCHOR_GAP : viewport.height - anchor.top + ANCHOR_GAP,
    // The panel grows out of the trigger's centre.
    originX: Math.round((anchor.left + anchor.right) / 2 - left),
    // The panel never runs off-screen: its list scrolls instead.
    room: Math.max(120, Math.floor(chosen === "below" ? roomBelow : roomAbove)),
    // Measure from the anchor, not the clamped panel, so changing columns cannot move the anchor.
    inlineRoom: Math.max(
      0,
      Math.floor((align === "end" ? anchor.right : viewport.width - anchor.left) - VIEWPORT_MARGIN),
    ),
  };
}

function samePlace(a: PopoverPlace | null, b: PopoverPlace): boolean {
  return (
    a !== null &&
    a.side === b.side &&
    a.left === b.left &&
    a.edge === b.edge &&
    a.originX === b.originX &&
    a.room === b.room &&
    a.inlineRoom === b.inlineRoom
  );
}

interface AnchoredPopover<A extends HTMLElement, P extends HTMLElement> {
  anchorRef: RefObject<A | null>;
  popoverRef: RefObject<P | null>;
  /** Inline position for the portaled, `position: fixed` panel. */
  style: React.CSSProperties;
  /** The side it opened on; set it as the panel's `data-side`. */
  side: PopoverSide;
}

/**
 * Places a portaled panel against its trigger (clamped into the viewport),
 * closes it on an outside press or Escape, and moves focus in on open: to the
 * `[data-pop-focus]` element when there is one. Escape, or closing while focus
 * is inside, returns focus to the trigger. It re-places itself when the window
 * or the panel resizes, so a panel that grows never runs off-screen.
 */
export function useAnchoredPopover<A extends HTMLElement, P extends HTMLElement>(
  open: boolean,
  close: () => void,
  side: PopoverSide | "auto",
  options: PopoverOptions = {},
): AnchoredPopover<A, P> {
  const anchorRef = useRef<A>(null);
  const popoverRef = useRef<P>(null);
  const [place, setPlace] = useState<PopoverPlace | null>(null);
  const closeRef = useRef(close);
  useLayoutEffect(() => {
    closeRef.current = close;
  });
  const align = options.align ?? "start";

  useLayoutEffect(() => {
    if (!open) return;
    const measure = (): void => {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      const next = placePopover(
        rect,
        {
          width: popoverRef.current?.offsetWidth ?? 0,
          height: popoverRef.current?.offsetHeight ?? 0,
        },
        { width: window.innerWidth, height: window.innerHeight },
        { side, align, zoom: appZoom() },
      );
      setPlace((prev) => (samePlace(prev, next) ? prev : next));
    };
    measure();
    window.addEventListener("resize", measure);
    const popover = popoverRef.current;
    const anchor = anchorRef.current;
    const observer =
      popover && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (popover) observer?.observe(popover);
    // The observer delivers the initial size before paint, including any clamping.
    const raf = observer ? null : requestAnimationFrame(measure);
    return () => {
      if (raf !== null) cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      if (popover?.contains(document.activeElement)) anchor?.focus({ preventScroll: true });
    };
  }, [open, side, align, options.surfaceKey]);

  // First placement removes visibility:hidden. Never steal focus on subsequent resizes.
  const visible = open && place !== null;
  useLayoutEffect(() => {
    if (visible)
      popoverRef.current
        ?.querySelector<HTMLElement>("[data-pop-focus]")
        ?.focus({ preventScroll: true });
  }, [visible, options.surfaceKey]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (anchorRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      if (
        target instanceof Element &&
        options.switchTriggers &&
        target.closest(options.switchTriggers)
      )
        return;
      closeRef.current();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      anchorRef.current?.focus({ preventScroll: true });
      closeRef.current();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, options.switchTriggers]);

  const edge = place?.edge ?? 0;
  const shown: PopoverSide = place?.side ?? (side === "below" ? "below" : "above");
  const style: React.CSSProperties &
    Record<"--pop-origin-x" | "--pop-room" | "--pop-inline-room", string> = {
    left: place?.left ?? 0,
    top: shown === "below" ? edge : undefined,
    bottom: shown === "above" ? edge : undefined,
    visibility: place ? "visible" : "hidden",
    "--pop-origin-x": `${place?.originX ?? 24}px`,
    "--pop-room": place ? `${place.room}px` : "100vh",
    "--pop-inline-room": `${place?.inlineRoom ?? 0}px`,
  };
  return { anchorRef, popoverRef, style, side: shown };
}
