import { useCallback, useEffect, useState, type RefObject } from "react";

export interface ImageBox {
  left: number;
  top: number;
  width: number;
  height: number;
  scale: number;
}

const MARGIN = 48;
const marginX = () => Math.min(MARGIN, window.innerWidth * 0.05);

// Keep small images at their native size until the user zooms in.
export function fitBox(w: number, h: number): ImageBox {
  const scale = Math.min(
    (window.innerWidth - marginX() * 2) / w,
    Math.max(1, window.innerHeight - MARGIN * 2) / h,
    1,
  );
  const width = w * scale;
  const height = h * scale;
  return {
    width,
    height,
    scale,
    left: (window.innerWidth - width) / 2,
    top: (window.innerHeight - height) / 2,
  };
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

// Center whichever axis still fits; let either edge of the other clear the controls.
function bound(start: number, length: number, viewport: number, margin: number): number {
  const space = viewport - length;
  if (space >= margin * 2) return space / 2;
  return clamp(start, space - margin, margin);
}

const MAX_SCALE = 8;

export function useImageZoom(
  dialog: RefObject<HTMLElement | null>,
  image: RefObject<HTMLImageElement | null>,
  fit: ImageBox | null,
  closing: boolean,
) {
  const [view, setView] = useState<ImageBox | null>(null);
  const box = view ?? fit;
  const reset = useCallback(() => setView(null), []);
  const move = useCallback(
    (
      factor: number,
      { x = window.innerWidth / 2, y = window.innerHeight / 2, dx = 0, dy = 0 } = {},
    ) => {
      if (!fit || closing) return;
      image.current?.getAnimations?.().forEach((a) => a.cancel());
      setView((current) => {
        const prev = current ?? fit;
        const scale = clamp(prev.scale * factor, fit.scale, MAX_SCALE);
        if (scale <= fit.scale + Number.EPSILON) return null;
        // Scale around the pointer, not the window's center.
        const ratio = scale / prev.scale;
        const width = fit.width * (scale / fit.scale);
        const height = fit.height * (scale / fit.scale);
        return {
          width,
          height,
          scale,
          left: bound(x + (prev.left - x) * ratio + dx, width, window.innerWidth, marginX()),
          top: bound(y + (prev.top - y) * ratio + dy, height, window.innerHeight, MARGIN),
        };
      });
    },
    [fit, closing, image],
  );

  const pan = useCallback((dx: number, dy: number) => move(1, { dx, dy }), [move]);

  useEffect(() => {
    const el = dialog.current;
    if (!el || closing) return;
    let gesture = 0;
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      if (gesture) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      if (e.ctrlKey || e.metaKey)
        move(Math.exp(-e.deltaY * unit * 0.01), { x: e.clientX, y: e.clientY });
      else pan(-e.deltaX * unit, -e.deltaY * unit);
    };
    // WKWebView sends cumulative gesture scales instead of Ctrl+wheel deltas.
    const pinch = (e: Event): void => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX?: number; clientY?: number };
      if (e.type === "gestureend") gesture = 0;
      else if (e.type === "gesturestart") gesture = 1;
      else if (gesture && Number.isFinite(g.scale) && g.scale > 0) {
        move(g.scale / gesture, { x: g.clientX, y: g.clientY });
        gesture = g.scale;
      }
    };
    const key = (e: KeyboardEvent): void => {
      if (e.altKey) return;
      switch (e.key) {
        case "+":
        case "=":
          move(1.5);
          break;
        case "-":
        case "_":
          move(1 / 1.5);
          break;
        case "0":
          reset();
          break;
        case "ArrowLeft":
          pan(64, 0);
          break;
        case "ArrowRight":
          pan(-64, 0);
          break;
        case "ArrowUp":
          pan(0, 64);
          break;
        case "ArrowDown":
          pan(0, -64);
          break;
        default:
          return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    const events = ["gesturestart", "gesturechange", "gestureend"];
    for (const type of events) el.addEventListener(type, pinch, { passive: false });
    el.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key, true);
    return () => {
      for (const type of events) el.removeEventListener(type, pinch);
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key, true);
    };
  }, [dialog, closing, move, pan, reset]);

  return { box, zoom: move, pan, reset, zoomed: view !== null, atMax: box?.scale === MAX_SCALE };
}
