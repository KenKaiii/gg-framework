import { useLayoutEffect, useState, type RefObject } from "react";

/** Character width of the ground, in px. */
export const GROUND_CW = 4;
/** Cells in the hidden probe the ground's real cell width is measured from. */
export const GROUND_PROBE = 20;
/** Critter size: grows with the lane, from a narrow tile to a wide window. */
const MIN_SIZE = 18;
const MAX_SIZE = 28;

/** Pure: the critters' size for a lane this many px wide. */
export function laneSize(width: number): number {
  return Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(width / 48)));
}

/**
 * The ground's columns and the critters' size for a track, kept to its width.
 * The cell is measured off a probe in the same box, so the window's zoom (or a
 * late font) can't leave the ground covering only part of the track.
 */
export function useGroundFit(
  trackRef: RefObject<HTMLElement | null>,
  probeRef: RefObject<HTMLElement | null>,
): { readonly cols: number; readonly size: number } {
  const [cols, setCols] = useState(0);
  const [size, setSize] = useState(MIN_SIZE);
  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    let alive = true;
    const measure = (): void => {
      if (!alive) return;
      const lane = el.getBoundingClientRect().width;
      const probe = probeRef.current?.getBoundingClientRect().width ?? 0;
      const cell = probe > 0 ? probe / GROUND_PROBE : GROUND_CW;
      setCols(Math.max(0, Math.floor(lane / cell)));
      setSize(laneSize(el.clientWidth));
    };
    measure();
    void document.fonts?.ready.then(measure);
    if (typeof ResizeObserver === "undefined") {
      return () => {
        alive = false;
      };
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      alive = false;
      ro.disconnect();
    };
  }, [trackRef, probeRef]);
  return { cols, size };
}
