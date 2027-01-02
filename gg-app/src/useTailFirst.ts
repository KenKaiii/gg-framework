import { useEffect, useLayoutEffect, useState } from "react";

/** A restored transcript longer than this mounts its newest rows first. */
export const TAIL_FIRST_MIN = 30;
/**
 * How many of the newest rows the first paint of a long restored transcript
 * holds, more (before it paints) while they don't fill the view. Each row
 * mounted in that frame is time the window can't paint.
 */
export const TAIL_FIRST_ROWS = 8;
/** How many older rows each following frame mounts, so no frame does all of them. */
export const TAIL_STEP_ROWS = 8;

/**
 * The rows to mount for a transcript just loaded from its session (`epoch`
 * bumps on each load): over {@link TAIL_FIRST_MIN} rows, only the newest
 * {@link TAIL_FIRST_ROWS} at first, so the view the reader lands on paints
 * without waiting on every older row; the rest mount {@link TAIL_STEP_ROWS} a
 * frame after that, and `onExpand` holds the reader's position each time.
 * Rows arriving live (no reload) are never held back. `fills` says whether the
 * rows mounted so far fill the view; while they don't, more mount at once.
 */
export function useTailFirst<T>(
  items: readonly T[],
  epoch: number,
  onExpand: () => void,
  fills: () => boolean = () => true,
  immediate = false,
): readonly T[] {
  // How many of the newest rows of load `epoch` are mounted (Infinity: all).
  const [shown, setShown] = useState({ epoch, count: Number.POSITIVE_INFINITY });
  let count = shown.count;
  if (shown.epoch !== epoch || (immediate && Number.isFinite(count))) {
    count =
      !immediate && items.length > TAIL_FIRST_MIN ? TAIL_FIRST_ROWS : Number.POSITIVE_INFINITY;
    setShown({ epoch, count });
  }
  const partial = count < items.length;

  useEffect(() => {
    if (!partial) return;
    // After this frame has painted: the next one mounts the next few.
    const frame = requestAnimationFrame(() =>
      setShown((s) => {
        if (s.epoch !== epoch) return s;
        const next = s.count + TAIL_STEP_ROWS;
        return { epoch, count: next >= items.length ? Number.POSITIVE_INFINITY : next };
      }),
    );
    return () => cancelAnimationFrame(frame);
  }, [partial, epoch, count, items.length]);

  // The rows so far leave the top of the view empty: more, before it paints.
  useLayoutEffect(() => {
    if (!partial || shown.epoch !== epoch || fills()) return;
    setShown((s) => {
      if (s.epoch !== epoch) return s;
      const next = s.count + TAIL_STEP_ROWS;
      return { epoch, count: next >= items.length ? Number.POSITIVE_INFINITY : next };
    });
  }, [partial, shown, epoch, fills, items.length]);

  // Older rows just mounted above the tail: restore the view before paint.
  useLayoutEffect(() => {
    if (shown.epoch === epoch && shown.count !== TAIL_FIRST_ROWS) onExpand();
    // Only a step of the expansion should re-pin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  return partial ? items.slice(-count) : items;
}
