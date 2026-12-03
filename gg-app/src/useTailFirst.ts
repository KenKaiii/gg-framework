import { useEffect, useLayoutEffect, useState } from "react";

/** A restored transcript longer than this mounts its newest rows first. */
export const TAIL_FIRST_MIN = 60;
/** How many of the newest rows the first paint of a long restored transcript holds. */
export const TAIL_FIRST_ROWS = 40;

/**
 * The rows to mount for a transcript just loaded from its session (`epoch`
 * bumps on each load): over {@link TAIL_FIRST_MIN} rows, only the newest
 * {@link TAIL_FIRST_ROWS} at first, so the view the reader lands on paints
 * without waiting on every older row; the rest mount two frames later and
 * `onExpand` re-pins the view to the bottom.
 */
export function useTailFirst<T>(
  items: readonly T[],
  epoch: number,
  onExpand: () => void,
): readonly T[] {
  // The load whose rows are all mounted.
  const [fullEpoch, setFullEpoch] = useState(epoch);
  const tailOnly = epoch !== fullEpoch && items.length > TAIL_FIRST_MIN;

  useEffect(() => {
    if (epoch === fullEpoch) return;
    if (!tailOnly) {
      setFullEpoch(epoch);
      return;
    }
    // After the tail has painted: the next frame's work is the rest.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setFullEpoch(epoch));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [epoch, fullEpoch, tailOnly]);

  const [expandedEpoch, setExpandedEpoch] = useState(epoch);
  useLayoutEffect(() => {
    if (tailOnly || expandedEpoch === fullEpoch) return;
    setExpandedEpoch(fullEpoch);
    // Older rows just mounted above the tail: back to the bottom.
    onExpand();
  }, [tailOnly, fullEpoch, expandedEpoch, onExpand]);

  return tailOnly ? items.slice(-TAIL_FIRST_ROWS) : items;
}
