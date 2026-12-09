import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PlayCritter, PlayTint } from "./agent";
import { ActivityPlayer, drawActivity, stillFrame, type CritterActivity } from "./critter-activity";
import { FILL_SCALE } from "./DotCritter";
import { TINT_FALLBACK } from "./dot-critter";
import { tokenRgb, useThemeName } from "./studio-ink";
import { studioMotionAllowed, subscribeTick } from "./studio-ticker";

/** The spin, the orbit and the little one walking off need room past the box. */
const SPAN = 1.8;

export interface ActivityCritterProps {
  readonly critter: PlayCritter;
  /** Box edge in CSS px. */
  readonly size: number;
  readonly activity: CritterActivity;
  /** Draws the art across the whole box, as DotCritter's `fill`. */
  readonly fill?: boolean;
  /** The little one a delegating critter buds off. */
  readonly miniTint?: PlayTint;
  readonly className?: string;
}

/** A Play critter acting out what its agent is doing, blending from one activity to the next. */
export function ActivityCritter({
  critter,
  size: box,
  activity,
  fill = false,
  miniTint,
  className,
}: ActivityCritterProps): React.ReactElement {
  const size = fill ? Math.round(box * FILL_SCALE) : box;
  const ref = useRef<HTMLCanvasElement>(null);
  const theme = useThemeName();
  const [player] = useState(() => new ActivityPlayer(activity));
  // The ticker's clock, so a change blends from the pose on screen.
  const now = useRef(0);
  const mini: PlayTint = miniTint ?? (critter.tint === "butter" ? "sky" : "butter");

  useLayoutEffect(() => player.set(activity, now.current), [player, activity]);

  useEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const span = size * SPAN;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(span * dpr);
    cv.height = Math.round(span * dpr);
    const rgb = tokenRgb(`--play-${critter.tint}`, TINT_FALLBACK[critter.tint]);
    const miniRgb = tokenRgb(`--play-${mini}`, TINT_FALLBACK[mini]);
    const still = !studioMotionAllowed();
    const paint = (t: number): void => {
      now.current = t;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, span, span);
      g.translate((size * (SPAN - 1)) / 2, (size * (SPAN - 1)) / 2);
      g.scale(size / 32, size / 32);
      const f = still ? stillFrame(player.activity) : player.frame(t);
      drawActivity(g, critter, f, rgb, size, miniRgb);
    };
    paint(now.current);
    if (still) return;
    return subscribeTick(paint);
    // A still critter redraws its new pose when the activity changes.
  }, [player, critter, size, theme, mini, activity]);

  const span = size * SPAN;
  return (
    <span
      className={`dot-critter activity-critter${className ? ` ${className}` : ""}`}
      data-tint={critter.tint}
      data-activity={activity}
      style={{ width: box, height: box }}
      aria-hidden="true"
    >
      <canvas
        ref={ref}
        style={{ width: span, height: span, left: (box - span) / 2, top: (box - span) / 2 }}
      />
    </span>
  );
}
