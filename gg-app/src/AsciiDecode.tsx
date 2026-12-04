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

/**
 * Pure: `text` with every letter from `settled` on swapped for a ramp glyph,
 * the same length, spaces and punctuation kept, so a label never changes size.
 */
export function stirFrame(text: string, settled: number, glyph = randomGlyph): string {
  return [...text]
    .map((ch, i) => (i < settled || !/[\p{L}\p{N}]/u.test(ch) ? ch : glyph()))
    .join("");
}

/** Each time `stir` goes up, scrambles the label in place and settles it left to right. */
function useAsciiStir(ref: React.RefObject<HTMLElement | null>, text: string, stir: number): void {
  const textRef = useRef(text);
  useEffect(() => {
    textRef.current = text;
  }, [text]);
  useEffect(() => {
    const el = ref.current;
    if (!el || stir === 0) return;
    if (!studioMotionAllowed() || typeof requestAnimationFrame !== "function") return;
    const label = textRef.current;
    const dur = decodeMs(label.length);
    const start = performance.now();
    let raf = 0;
    const tick = (now: number): void => {
      const settled = Math.floor(label.length * Math.min(1, (now - start) / dur));
      el.textContent = stirFrame(label, settled);
      if (settled < label.length) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = textRef.current;
    };
  }, [ref, stir]);
}

/**
 * A decorative label that decodes in; give its control the accessible name.
 * Raising `stir` scrambles it in place (a hover's nudge).
 */
export function DecodeText({
  text,
  className,
  stir = 0,
}: {
  readonly text: string;
  readonly className?: string;
  readonly stir?: number;
}): React.ReactElement {
  const ref = useAsciiDecode<HTMLSpanElement>(text);
  useAsciiStir(ref, text, stir);
  return <span ref={ref} className={className} aria-hidden="true" />;
}
