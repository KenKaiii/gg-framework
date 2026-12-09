import { useEffect, useState } from "react";
import { formatElapsed } from "./activity-format";
import { ActivityCritter } from "./ActivityCritter";
import { playActivity } from "./play-activity";
import type { PlayFace } from "./play-skin";
import { ShimmerText } from "./ShimmerText";
import { theme } from "./theme";
import type { Item } from "./transcript-item";
import { useMotionLevel } from "./window-motion";
import { WORKING_LEAVE_MS, type WorkingState } from "./WorkingLine";
import "./WorkingLine.css";
import "./PlayWorkingLine.css";

/** How long the done or failed beat stays after the turn ends, before the line fades. */
export const PLAY_DONE_BEAT_MS = 2_500;

export interface PlayWorkingLineProps {
  /** The agent's turn is going (or your message is on its way). */
  readonly active: boolean;
  /** Who is working: its critter and name. */
  readonly face: PlayFace;
  /** The thread, so the line can say what the agent is doing. */
  readonly items: readonly Item[];
  /** When the turn began (ms); the clock reads from here. */
  readonly startedAt: number | null;
  readonly state?: WorkingState;
  readonly sending?: boolean;
}

type Phase = "off" | "on" | "beat" | "leaving";

const reducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Play's working line, under the chat: the agent's critter acting out what it does,
 * its name, the action and the time so far. After the turn it holds a done (or
 * failed) beat, then fades.
 */
export function PlayWorkingLine({
  active,
  face,
  items,
  startedAt,
  state = "working",
  sending = false,
}: PlayWorkingLineProps): React.ReactElement {
  const [phase, setPhase] = useState<Phase>(active ? "on" : "off");
  if (active && phase !== "on") setPhase("on");
  if (!active && phase === "on") setPhase("beat");
  // The turn's start, kept for the beat after it ends.
  const [began, setBegan] = useState(startedAt);
  if (active && startedAt !== began) setBegan(startedAt);

  useEffect(() => {
    if (phase === "beat") {
      const timer = setTimeout(() => setPhase("leaving"), PLAY_DONE_BEAT_MS);
      return () => clearTimeout(timer);
    }
    if (phase === "leaving") {
      const timer = setTimeout(() => setPhase("off"), reducedMotion() ? 0 : WORKING_LEAVE_MS);
      return () => clearTimeout(timer);
    }
  }, [phase]);

  const motion = useMotionLevel();
  const [now, setNow] = useState(() => Date.now());
  const ticking = phase === "on" && motion !== "off" && state !== "interrupted";
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);

  if (phase === "off") return <div className="turn-lane play-turn-lane" />;

  const working = phase === "on";
  const { activity, text } = playActivity({
    items,
    running: working,
    state,
    sending,
    // A clock that isn't ticking would hold a quick tool's motion forever.
    now: ticking ? now : undefined,
  });
  const waitingToStart = working && sending && state === "working";
  const elapsed =
    began !== null && !waitingToStart ? formatElapsed(Math.max(0, now - began)) : null;
  const shimmer = working && state !== "waiting" && state !== "interrupted";
  const spoken = !working
    ? activity === "failed"
      ? "stopped on an error"
      : "is done"
    : state === "waiting"
      ? "is waiting for your answer"
      : state === "interrupted"
        ? "was interrupted"
        : "is working";

  return (
    <div className="turn-lane play-turn-lane">
      <div
        className="working-line play-working-line"
        data-activity={activity}
        data-leaving={phase === "leaving" || undefined}
        style={{ "--play-author": `var(--play-${face.critter.tint})` } as React.CSSProperties}
      >
        <span className="sr-only" role="status">
          {`${face.name} ${spoken}`}
        </span>
        <span className="working-parts play-working-parts" aria-hidden="true" title={text}>
          <span className="play-working-face">
            <ActivityCritter critter={face.critter} size={28} activity={activity} fill />
          </span>
          <span className="play-working-name">{face.name}</span>
          <span key={text} className="working-word play-working-text fade-swap">
            {shimmer ? (
              <ShimmerText base={theme.textMuted} bright={theme.text}>
                {text}
              </ShimmerText>
            ) : (
              text
            )}
          </span>
          {elapsed && <span className="working-time">{elapsed}</span>}
        </span>
      </div>
    </div>
  );
}
