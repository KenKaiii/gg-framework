import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { XIcon } from "@phosphor-icons/react";
import { readChatImage } from "./agent";
import { prefersReducedMotion } from "./transcript-motion";

interface Shown {
  readonly src: string;
  readonly alt: string;
  /** The thumbnail it grows out of and shrinks back into. */
  readonly from: HTMLElement | null;
  /** The image's file when `src` is only a downscaled preview: shown instead, full size. */
  readonly original?: string;
}

let shown: Shown | null = null;
const listeners = new Set<() => void>();
const emit = (): void => listeners.forEach((l) => l());

/** Show an image full size, in the app, growing out of `from` (its thumbnail). */
export function openImage(
  src: string,
  from?: HTMLElement | null,
  alt = "",
  original?: string,
): void {
  shown = { src, alt, from: from ?? null, ...(original ? { original } : {}) };
  emit();
}

function close(): void {
  shown = null;
  emit();
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

const OPEN_MS = 340;
const CLOSE_MS = 300;
/** `--ease-expo` (scripts/motion-tokens.test.mjs keeps them equal). */
const EASE_EXPO = "cubic-bezier(0.16, 1, 0.3, 1)";
/** Closing glides in on a gentler curve: expo's long crawl made the landing look like a snap. */
const EASE_LAND = "cubic-bezier(0.32, 0.72, 0, 1)";
const MARGIN = 48;
/** The open picture's corner radius; the thumbnail's own is read from it. */
const OPEN_RADIUS = 14;
const OPEN_SHADOW = "0 24px 80px -16px rgb(0 0 0 / 0.7)";
const NO_SHADOW = "0 0 0 0 rgb(0 0 0 / 0)";

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Fit an image of natural size w×h inside the window, never enlarged (that blurs it). */
export function fitBox(w: number, h: number): Box {
  const maxW = window.innerWidth - MARGIN * 2;
  const maxH = window.innerHeight - MARGIN * 2;
  const scale = Math.min(maxW / w, maxH / h, 1);
  const width = Math.max(1, Math.round(w * scale));
  const height = Math.max(1, Math.round(h * scale));
  return {
    left: Math.round((window.innerWidth - width) / 2),
    top: Math.round((window.innerHeight - height) / 2),
    width,
    height,
  };
}

/** The picture inside a thumbnail (or the thumbnail itself, when it is one). */
function thumbImage(from: HTMLElement | null): HTMLElement | null {
  if (!from) return null;
  return from instanceof HTMLImageElement ? from : (from.querySelector("img") ?? from);
}

/** What hides while the picture is open: the whole card, save button and all. */
function thumbCard(from: HTMLElement | null): HTMLElement | null {
  return from?.closest<HTMLElement>(".img-card") ?? from;
}

/**
 * The frame that lays the open picture exactly over its thumbnail: position,
 * scale, and a radius divided by that scale so the corners land at the
 * thumbnail's own curve instead of snapping to it at the end.
 */
function thumbFrame(box: Box, from: DOMRect, radius: number): Keyframe {
  const sx = from.width / box.width;
  const sy = from.height / box.height;
  return {
    transform: `translate(${from.left - box.left}px, ${from.top - box.top}px) scale(${sx}, ${sy})`,
    borderRadius: `${radius / sx}px / ${radius / sy}px`,
    boxShadow: NO_SHADOW,
  };
}

const OPEN_FRAME: Keyframe = {
  transform: "none",
  borderRadius: `${OPEN_RADIUS}px / ${OPEN_RADIUS}px`,
  boxShadow: OPEN_SHADOW,
};

function visibleRect(el: HTMLElement | null): DOMRect | null {
  if (!el || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
}

function cornerRadius(el: HTMLElement | null): number {
  if (!el) return 0;
  const own = parseFloat(getComputedStyle(el).borderTopLeftRadius);
  if (own > 0) return own;
  // A ring-clipped card rounds its picture from the outside.
  const card = el.closest<HTMLElement>(".img-card, .user-img-open, .attach-thumb-open");
  return card ? parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0 : 0;
}

/** Mounted once per window: the expanded view of whatever `openImage` shows. */
export function ImageViewerHost(): React.ReactElement | null {
  const current = useSyncExternalStore(subscribe, () => shown);
  const [live, setLive] = useState<Shown | null>(null);
  useEffect(() => {
    if (current) setLive(current);
  }, [current]);
  const gone = useCallback(() => setLive(null), []);
  if (!live) return null;
  return <ImageViewer key={live.src} item={live} closing={current === null} onGone={gone} />;
}

function ImageViewer({
  item,
  closing,
  onGone,
}: {
  readonly item: Shown;
  readonly closing: boolean;
  readonly onGone: () => void;
}): React.ReactElement {
  const imgRef = useRef<HTMLImageElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [src, setSrc] = useState(item.src);
  const returnFocus = useRef<Element | null>(document.activeElement);
  const opened = useRef(false);

  // Size from the thumbnail's own pixels when it has them, else load first.
  // A preview opens as its original file, loaded and sized before it shows.
  useLayoutEffect(() => {
    let cancelled = false;
    const fromPreview = (): void => {
      if (cancelled) return;
      setSrc(item.src);
      const thumb = thumbImage(item.from);
      if (thumb instanceof HTMLImageElement && thumb.naturalWidth > 0) {
        setBox(fitBox(thumb.naturalWidth, thumb.naturalHeight));
        return;
      }
      const probe = new Image();
      probe.onload = () => {
        if (!cancelled) setBox(fitBox(probe.naturalWidth || 800, probe.naturalHeight || 600));
      };
      probe.onerror = () => {
        if (!cancelled) setBox(fitBox(800, 600));
      };
      probe.src = item.src;
    };
    if (!item.original) {
      fromPreview();
      return;
    }
    void readChatImage(item.original).then((url) => {
      if (cancelled) return;
      if (!url) return fromPreview();
      const probe = new Image();
      probe.onload = () => {
        if (cancelled || !probe.naturalWidth) return fromPreview();
        setSrc(url);
        setBox(fitBox(probe.naturalWidth, probe.naturalHeight));
      };
      probe.onerror = fromPreview;
      probe.src = url;
    });
    return () => {
      cancelled = true;
    };
  }, [item]);

  // Grow in from the thumbnail (or fade in when there's none, or less motion).
  useLayoutEffect(() => {
    const img = imgRef.current;
    const back = backRef.current;
    if (!box || !img || !back || opened.current) return;
    opened.current = true;
    const thumb = thumbImage(item.from);
    const from = visibleRect(thumb);
    const still = prefersReducedMotion();
    back.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: OPEN_MS, easing: "ease-out" });
    img.animate?.(
      from && !still
        ? [thumbFrame(box, from, cornerRadius(thumb)), OPEN_FRAME]
        : [
            { opacity: 0, transform: still ? "none" : "scale(0.96)" },
            { opacity: 1, transform: "none" },
          ],
      { duration: OPEN_MS, easing: EASE_EXPO },
    );
    thumbCard(item.from)?.style.setProperty("visibility", "hidden");
    closeRef.current?.focus();
  }, [box, item]);
  useEffect(() => {
    const card = thumbCard(item.from);
    return () => {
      card?.style.removeProperty("visibility");
    };
  }, [item]);

  // Shrink back into the thumbnail, then unmount.
  useEffect(() => {
    if (!closing) return;
    const img = imgRef.current;
    const back = backRef.current;
    if (!box || !img || !back) {
      onGone();
      return;
    }
    const thumb = thumbImage(item.from);
    const from = visibleRect(thumb);
    const still = prefersReducedMotion();
    const opts = { duration: CLOSE_MS, easing: EASE_LAND, fill: "forwards" as const };
    back.animate?.([{ opacity: 1 }, { opacity: 0 }], { ...opts, easing: "ease-in-out" });
    const anim = img.animate?.(
      from && !still
        ? [OPEN_FRAME, thumbFrame(box, from, cornerRadius(thumb))]
        : [{ opacity: 1 }, { opacity: 0, transform: still ? "none" : "scale(0.96)" }],
      opts,
    );
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      // Show the card before the open picture goes, in the same frame, so the
      // hand-off has no gap.
      thumbCard(item.from)?.style.removeProperty("visibility");
      if (returnFocus.current instanceof HTMLElement && returnFocus.current.isConnected) {
        returnFocus.current.focus({ preventScroll: true });
      }
      onGone();
    };
    if (anim) anim.onfinish = finish;
    // Never stuck open if the animation is dropped (hidden window, test runner).
    const t = window.setTimeout(finish, CLOSE_MS + 120);
    return () => window.clearTimeout(t);
  }, [closing, box, item, onGone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key === "Tab") {
        // One control: keep focus on it.
        e.preventDefault();
        closeRef.current?.focus();
      }
    };
    const onResize = (): void => {
      const img = imgRef.current;
      if (img?.naturalWidth) setBox(fitBox(img.naturalWidth, img.naturalHeight));
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return createPortal(
    <div
      className="imgview"
      role="dialog"
      aria-modal="true"
      aria-label={item.alt || "Image"}
      data-closing={closing || undefined}
      onClick={close}
    >
      <div ref={backRef} className="imgview-back" />
      {box && (
        <img
          ref={imgRef}
          className="imgview-img"
          src={src}
          alt={item.alt}
          style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
          onClick={(e) => e.stopPropagation()}
        />
      )}
      <button
        ref={closeRef}
        type="button"
        className="imgview-close"
        aria-label="Close image"
        title="Close (Esc)"
        onClick={(e) => {
          e.stopPropagation();
          close();
        }}
      >
        <XIcon size={16} weight="bold" aria-hidden="true" />
      </button>
    </div>,
    document.body,
  );
}
