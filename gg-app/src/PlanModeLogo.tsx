// The chat's plan-mode line: PLAN MODE in the hero's lettering, condensing out
// of dust when the agent enters plan mode, with its reason underneath. Once the
// plan is decided it dissolves into the outcome (APPROVED, REVISED, SHELVED).
// Rows loaded from history, hidden windows and reduced motion show the word settled.
import { useEffect, useRef } from "react";
import { asciiStyle } from "./ascii-metrics";
import { createHeat, isWarm, paintHeat } from "./ascii-heat";
import type { PlanDecision } from "./PlanDecisionNotice";
import { PLAN_OUTCOME_WORD } from "./plan-outcome";
import { studioMotionAllowed } from "./studio-ticker";
import { dissolve, dissolveTiming } from "./vendor/ascii-rest/dissolve";
import { readMotionLevel } from "./window-motion";

const COLS = 96;
const ROWS = 9;
/** Character width: smaller than Home's 4px, it's a heading in the chat. */
const CW = 3;
/** A little quicker than Home's hero: it's news, not a resting title. */
const SPEED = 1.15;

/**
 * Pure: where a change from `from` to `to` starts and settles on the
 * dissolve's clock (u = t + 1; the change begins at u = hold). From blank, the
 * new word only starts landing about a second in, so that lead-in is skipped.
 */
export function bannerTimeline(from: string, to: string): { start: number; end: number } {
  const { hold, trans } = dissolveTiming([from, to]);
  const start = hold - 1 + (from.trim() ? 0 : 0.7);
  return { start, end: hold - 1 + trans + 0.1 };
}

/** One word, settled. */
function settled(word: string): string {
  return dissolve({ words: [word], cols: COLS, rows: ROWS, align: "start" })(-0.5);
}

export function PlanModeLogo({
  reason,
  fresh = false,
  outcome,
}: {
  reason?: string;
  /** A row that just arrived: PLAN MODE condenses in instead of standing there. */
  fresh?: boolean;
  /** What the user did with the plan, once decided. */
  outcome?: PlanDecision;
}): React.ReactElement {
  const word = outcome ? PLAN_OUTCOME_WORD[outcome] : "PLAN MODE";
  const ref = useRef<HTMLPreElement>(null);
  // The word on screen, or blank for a fresh row that hasn't played yet.
  const shown = useRef<string | null>(fresh ? " " : null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = shown.current;
    shown.current = word;
    const animate =
      from !== null && from !== word && studioMotionAllowed() && readMotionLevel() === "full";
    if (!animate) {
      el.textContent = settled(word);
      return;
    }
    const frame = dissolve({ words: [from, word], cols: COLS, rows: ROWS, align: "start" });
    const { start, end } = bannerTimeline(from, word);
    const warmth = createHeat();
    const origin = performance.now();
    let last = origin;
    let raf = 0;
    const step = (now: number): void => {
      const t = Math.min(end, start + ((now - origin) / 1000) * SPEED);
      paintHeat(el, frame(t), warmth, Math.min(0.1, (now - last) / 1000));
      last = now;
      // Keep painting the last frame until its coral has cooled.
      if (t < end || isWarm(warmth)) raf = requestAnimationFrame(step);
    };
    paintHeat(el, frame(start), warmth, 0);
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = settled(word);
    };
  }, [word]);

  return (
    <div className="plan-logo">
      <div className="plan-logo-title">
        <span className="sr-only">Plan mode</span>
        <pre
          ref={ref}
          className="ascii plan-logo-banner"
          aria-hidden="true"
          style={asciiStyle(CW)}
        />
      </div>
      {reason ? <p className="plan-logo-reason">{reason}</p> : null}
    </div>
  );
}
