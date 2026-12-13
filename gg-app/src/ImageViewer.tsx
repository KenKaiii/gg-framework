import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { readChatImage } from "./agent";
import { prefersReducedMotion } from "./transcript-motion";
import { SolarIcon } from "./SolarIcon";
import { useDialogFocus } from "./dialog-focus";
import { fitBox, useImageZoom, type ImageBox } from "./useImageZoom";

export { fitBox };

interface Shown {
  readonly id: number;
  readonly src: string;
  readonly alt: string;
  /** The thumbnail it grows out of and shrinks back into. */
  readonly from: HTMLElement | null;
  /** The image's file when `src` is only a downscaled preview: shown instead, full size. */
  readonly original?: string;
}

let sequence = 0;
let shown: { item: Shown; closing: boolean } | null = null;

// A late link read must not replace a newer click, even a direct thumbnail click.
export function beginImageRequest(): () => boolean {
  const request = ++sequence;
  return () => request === sequence;
}

const listeners = new Set<() => void>();
const emit = (): void => listeners.forEach((l) => l());

/** Show an image full size, in the app, growing out of `from` (its thumbnail). */
export function openImage(
  src: string,
  from?: HTMLElement | null,
  alt = "",
  original?: string,
): void {
  const item = { id: ++sequence, src, alt, from: from ?? null, ...(original ? { original } : {}) };
  shown = { item, closing: false };
  emit();
}

function close(): void {
  if (!shown || shown.closing) return;
  ++sequence;
  shown = { ...shown, closing: true };
  emit();
}

function finishClose(item: Shown): void {
  if (shown?.item !== item || !shown.closing) return;
  shown = null;
  emit();
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
    if (!listeners.size && shown?.closing) shown = null;
  };
};

const OPEN_MS = 340;
const CLOSE_MS = 300;
/** `--ease-expo` (scripts/motion-tokens.test.mjs keeps them equal). */
const EASE_EXPO = "cubic-bezier(0.16, 1, 0.3, 1)";
/** Closing glides in on a gentler curve: expo's long crawl made the landing look like a snap. */
const EASE_LAND = "cubic-bezier(0.32, 0.72, 0, 1)";
/** The open picture's corner radius; the thumbnail's own is read from it. */
const OPEN_RADIUS = 14;
const OPEN_SHADOW = "0 24px 80px -16px rgb(0 0 0 / 0.7)";
const NO_SHADOW = "0 0 0 0 rgb(0 0 0 / 0)";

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
function thumbFrame(box: ImageBox, from: DOMRect, radius: number): Keyframe {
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
  if (!current) return null;
  return <ImageViewer key={current.item.id} item={current.item} closing={current.closing} />;
}

function ImageViewer({
  item,
  closing,
}: {
  readonly item: Shown;
  readonly closing: boolean;
}): React.ReactElement {
  const imgRef = useRef<HTMLImageElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<ImageBox | null>(null);
  const { box, zoom, pan, reset, zoomed, atMax } = useImageZoom(dialogRef, imgRef, fit, closing);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  useDialogFocus(dialogRef);
  const [src, setSrc] = useState(item.src);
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
        setFit(fitBox(thumb.naturalWidth, thumb.naturalHeight));
        return;
      }
      const probe = new Image();
      probe.onload = () => {
        if (!cancelled) setFit(fitBox(probe.naturalWidth || 800, probe.naturalHeight || 600));
      };
      probe.onerror = () => {
        if (!cancelled) setFit(fitBox(800, 600));
      };
      probe.src = item.src;
    };
    if (!item.original) {
      fromPreview();
    } else {
      void readChatImage(item.original).then((url) => {
        if (cancelled) return;
        if (!url) return fromPreview();
        const probe = new Image();
        probe.onload = () => {
          if (cancelled || !probe.naturalWidth) return fromPreview();
          setSrc(url);
          setFit(fitBox(probe.naturalWidth, probe.naturalHeight));
        };
        probe.onerror = fromPreview;
        probe.src = url;
      });
    }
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
  }, [box, item]);
  useLayoutEffect(() => {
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
      finishClose(item);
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
      finishClose(item);
    };
    if (anim) anim.onfinish = finish;
    // Never stuck open if the animation is dropped (hidden window, test runner).
    const t = window.setTimeout(finish, CLOSE_MS + 120);
    return () => {
      done = true;
      if (anim) anim.onfinish = null;
      window.clearTimeout(t);
    };
  }, [closing, box, item]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    const onResize = (): void => {
      const img = imgRef.current;
      if (!closing && img?.naturalWidth) {
        reset();
        setFit(fitBox(img.naturalWidth, img.naturalHeight));
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
    };
  }, [closing, reset]);

  // Match pointer coordinates and thumbnail rectangles even with app-wide CSS zoom.
  const appZoom = parseFloat(document.documentElement.style.getPropertyValue("zoom")) || 1;
  return createPortal(
    <div
      ref={dialogRef}
      className="imgview"
      style={{ zoom: 1 / appZoom }}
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
          draggable={false}
          data-zoomed={zoomed || undefined}
          onDoubleClick={(e) => {
            if (zoomed) reset();
            else zoom(Math.max(2, 1 / box.scale), { x: e.clientX, y: e.clientY });
          }}
          onPointerDown={(e) => {
            if (!zoomed || e.button !== 0 || !e.isPrimary) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          }}
          onPointerMove={(e) => {
            const start = drag.current;
            if (!start || start.id !== e.pointerId) return;
            pan(e.clientX - start.x, e.clientY - start.y);
            start.x = e.clientX;
            start.y = e.clientY;
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
        />
      )}
      <div className="imgview-tools" onClick={(e) => e.stopPropagation()}>
        {box && (
          <div className="imgview-zoom" role="group" aria-label="Image zoom">
            <button
              type="button"
              aria-label="Zoom out"
              title="Zoom out (−)"
              disabled={!zoomed}
              onClick={() => zoom(1 / 1.5)}
            >
              <SolarIcon name="minus" />
            </button>
            <button
              type="button"
              className="imgview-percent"
              title="Fit to window (0)"
              aria-label={`Zoom ${Math.round(box.scale * 100)}%. Fit to window`}
              onClick={reset}
            >
              {Math.round(box.scale * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in"
              title="Zoom in (+)"
              disabled={atMax}
              onClick={() => zoom(1.5)}
            >
              <SolarIcon name="add" />
            </button>
          </div>
        )}
        <button
          type="button"
          data-modal-initial-focus=""
          className="imgview-close"
          aria-label="Close image"
          title="Close (Esc)"
          onClick={close}
        >
          <SolarIcon name="close" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
