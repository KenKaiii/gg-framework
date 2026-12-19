import { useEffect, useState } from "react";
import type { WorkUpdate } from "./agent";
import { WorkProgress, type WorkingPlan } from "./WorkProgress";
import { formatElapsed } from "./activity-format";
import { ShimmerText } from "./ShimmerText";
import { StatusGlyph } from "./StatusGlyph";
import { theme } from "./theme";
import { useMotionLevel } from "./window-motion";
import "./WorkingLine.css";

/** What the line says in place of its rotating word. */
export type WorkingState = "working" | "waiting" | "stopping" | "retrying" | "interrupted";

/** One word for the whole turn, whatever it is doing; it moves on every few seconds. */
export const WORKING_WORDS = [
  "Grinding…",
  "Rubber-ducking…",
  "Speedrunning…",
  "Yak-shaving…",
  "Leveling up…",
  "Spelunking…",
  "Min-maxing…",
  "Bit-twiddling…",
  "Respawning…",
  "Wrangling…",
  "Questing…",
  "Tinkering…",
  "Combo-ing…",
  "Untangling…",
  "Farming XP…",
  "Hacking away…",
  "Button-mashing…",
  "Bug-hunting…",
  "Loading the next level…",
  "Vibe-coding…",
] as const;
export const WORD_MS = 7_000;
/** Matches `.working-line[data-leaving]`'s fade in WorkingLine.css. */
export const WORKING_LEAVE_MS = 240;

const STATE_WORDS: Record<Exclude<WorkingState, "working">, string> = {
  waiting: "Waiting for you",
  stopping: "Stopping…",
  retrying: "Retrying…",
  interrupted: "Interrupted",
};
const SPOKEN: Record<WorkingState, string> = {
  working: "working",
  waiting: "waiting for your answer",
  stopping: "stopping",
  retrying: "retrying",
  interrupted: "interrupted",
};

/**
 * The turn's word: fixed by when the turn began and how long it has run, so
 * a remount or another window shows the same one.
 */
export function workingWord(startedAt: number | null, now: number): string {
  const n = WORKING_WORDS.length;
  if (startedAt === null) return WORKING_WORDS[0];
  const seed = Math.floor(startedAt / 1000) % n;
  const step = Math.floor(Math.max(0, now - startedAt) / WORD_MS);
  return WORKING_WORDS[(seed + step) % n];
}

export interface WorkingLineProps {
  /** When the turn began (ms); the clock reads from here. */
  startedAt: number | null;
  state?: WorkingState;
  /** Whose turn: GG's ink, or Ken's colour. */
  who?: "gg" | "ken";
  /** An approved plan in progress: "step 2 of 5". */
  plan?: WorkingPlan | null;
  activity?: string;
  updates?: readonly WorkUpdate[];
  /** The message is on its way and the run hasn't started yet: "Sending…", no clock. */
  sending?: boolean;
}

/**
 * The line under the reply being written: a turning mark, a rotating word and
 * the time so far. Special states (stopping, retrying…) replace the word.
 */
export function WorkingLine({
  startedAt,
  state = "working",
  who = "gg",
  plan = null,
  activity,
  updates,
  sending = false,
  leaving = false,
}: WorkingLineProps & { leaving?: boolean }): React.ReactElement {
  const motion = useMotionLevel();
  const [now, setNow] = useState(() => Date.now());
  const ticking = !leaving && motion !== "off" && state !== "interrupted";
  // The clock keeps counting in a visible background window; a hidden one
  // skips the ticks and catches up when shown.
  useEffect(() => {
    if (!ticking) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);

  if (
    who === "gg" &&
    activity &&
    !sending &&
    state === "working" &&
    startedAt !== null &&
    now - startedAt >= 30_000
  ) {
    return leaving ? (
      <></>
    ) : (
      <WorkProgress
        key={startedAt}
        startedAt={startedAt}
        clock={now}
        activity={activity}
        updates={updates ?? []}
        plan={plan}
      />
    );
  }
  const waitingToStart = sending && state === "working";
  const label =
    state !== "working"
      ? STATE_WORDS[state]
      : waitingToStart
        ? "Sending…"
        : workingWord(startedAt, now);
  const base = who === "ken" ? theme.ken : theme.textMuted;
  const elapsed =
    startedAt !== null && !waitingToStart ? formatElapsed(Math.max(0, now - startedAt)) : null;
  const step =
    plan && plan.total > 0 && plan.done < plan.total
      ? `step ${plan.done + 1} of ${plan.total}`
      : null;

  return (
    <div
      className="working-line"
      data-who={who}
      data-state={state}
      data-leaving={leaving || undefined}
    >
      <span className="sr-only" role="status">
        {`${who === "ken" ? "Ken" : "GG"} is ${waitingToStart ? "sending your message" : SPOKEN[state]}`}
      </span>
      <span className="working-parts" aria-hidden="true">
        <StatusGlyph
          status={state === "interrupted" ? "stop" : state === "waiting" ? "ask" : "run"}
          size={12}
        />
        <span key={label} className="working-word fade-swap">
          {state === "interrupted" || state === "waiting" ? (
            label
          ) : (
            <ShimmerText base={base} bright={theme.text}>
              {label}
            </ShimmerText>
          )}
        </span>
        {elapsed && <span className="working-time">{elapsed}</span>}
        {step && <span className="working-step">{step}</span>}
      </span>
    </div>
  );
}

/**
 * The turn's lane after the chat's last row: holds the working line while
 * `active`, then fades it out in place. `folded`: the last row now carries its
 * own time lane, so once idle the slot takes no room (the same frame the time
 * lane appears). Reduced motion: the line simply goes.
 */
export function WorkingLineSlot({
  active,
  folded = false,
  ...props
}: WorkingLineProps & { active: boolean; folded?: boolean }): React.ReactElement {
  const [shown, setShown] = useState(active);
  // What it said last while active: the line fades out as it was.
  const [last, setLast] = useState<WorkingLineProps>(props);
  if (active && !sameLine(last, props)) setLast(props);
  if (active && !shown) setShown(true);
  useEffect(() => {
    if (active || !shown) return;
    const reduce =
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(false), WORKING_LEAVE_MS);
    return () => clearTimeout(timer);
  }, [active, shown]);
  return (
    <div className="turn-lane" data-folded={(!active && folded) || undefined}>
      {shown && <WorkingLine {...last} leaving={!active} />}
    </div>
  );
}

function sameLine(a: WorkingLineProps, b: WorkingLineProps): boolean {
  return (
    a.startedAt === b.startedAt &&
    a.state === b.state &&
    a.who === b.who &&
    (a.sending ?? false) === (b.sending ?? false) &&
    a.activity === b.activity &&
    a.updates === b.updates &&
    a.plan?.steps === b.plan?.steps &&
    a.plan?.done === b.plan?.done &&
    a.plan?.total === b.plan?.total
  );
}
