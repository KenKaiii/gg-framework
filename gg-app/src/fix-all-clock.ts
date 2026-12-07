import { useEffect, useMemo, useState } from "react";
import { formatElapsed } from "./activity-format";
import type { BoxClock } from "./fix-all";
import { studioMotionAllowed, subscribeTick } from "./studio-ticker";

/**
 * The clock a Fix all box draws with while something runs: elapsed time ticks every second, and
 * the sweep moves on the Studio's shared ticker (still with reduced motion or in the background).
 */
export function useBoxClock(active: boolean): BoxClock {
  const [now, setNow] = useState(() => Date.now());
  const [t, setT] = useState<number | null>(null);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    const off = subscribeTick(setT);
    return () => {
      window.clearInterval(timer);
      off();
    };
  }, [active]);
  return useMemo(
    () => ({
      t: active && studioMotionAllowed() ? (t ?? 0) : null,
      elapsed: (since: string) => {
        const ms = now - Date.parse(since);
        return Number.isFinite(ms) ? formatElapsed(Math.max(0, ms)) : "";
      },
    }),
    [active, now, t],
  );
}
