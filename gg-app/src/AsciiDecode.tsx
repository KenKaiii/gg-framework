import { useEffect, useRef } from "react";
import { studioMotionAllowed } from "./studio-ticker";

/** The Studio's ASCII ramp, the same glyphs the loading skeletons decode from. */
export const DECODE_GLYPHS = ":-=+*#%@░▒▓<>[]{}";
export const randomGlyph = (): string =>
  DECODE_GLYPHS[(Math.random() * DECODE_GLYPHS.length) | 0] ?? "░";

/** A short label's decode: quick, but long enough to read as one. */
export const decodeMs = (length: number): number => Math.min(700, Math.max(280, length * 35));

/**
 * Types `text` into the element left to right behind a re-rolling glyph lead,
 * each time the text changes: the prompt enhancer's decode, for short labels.
 * Set at once with reduced motion.
 */
export function useAsciiDecode<T extends HTMLElement>(text: string): React.RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!studioMotionAllowed() || typeof requestAnimationFrame !== "function") {
      el.textContent = text;
      return;
    }
    const total = text.length;
    const dur = decodeMs(total);
    const start = performance.now();
    let raf = 0;
    const tick = (now: number): void => {
      const shown = Math.floor(total * Math.min(1, (now - start) / dur));
      if (shown >= total) {
        el.textContent = text;
        return;
      }
      el.textContent = text.slice(0, shown) + randomGlyph();
      raf = requestAnimationFrame(tick);
    };
    el.textContent = randomGlyph();
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = text;
    };
  }, [text]);
  return ref;
}

/** A decorative label that decodes in; give its control the accessible name. */
export function DecodeText({
  text,
  className,
}: {
  readonly text: string;
  readonly className?: string;
}): React.ReactElement {
  const ref = useAsciiDecode<HTMLSpanElement>(text);
  return <span ref={ref} className={className} aria-hidden="true" />;
}
