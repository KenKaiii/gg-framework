// The one Web Audio context behind every synthesized sound, running only while
// something is audible. A context left running keeps the audio pipeline open
// in silence: about 1.3% of a core per window, hidden or not, for as long as
// the window lives (measured), and the system counts it as audio playing. So
// it rests once the last cue has rung out and wakes for the next one.

let shared: AudioContext | null = null;
let restTimer: ReturnType<typeof setTimeout> | null = null;
/** `performance.now()` after which nothing scheduled is still sounding. */
let quietAt = 0;

/** Slack past a cue's end: the resume it may have waited for, and its fade. */
const REST_TAIL_MS = 500;

/** The context, awake, for a cue about to be scheduled. Null without Web Audio. */
export function soundContext(): AudioContext | null {
  if (typeof window === "undefined" || typeof window.AudioContext !== "function") return null;
  shared ??= new window.AudioContext();
  if (shared.state === "suspended") void shared.resume().catch(() => {});
  return shared;
}

function armRest(ac: AudioContext): void {
  if (restTimer !== null) clearTimeout(restTimer);
  restTimer = setTimeout(
    () => {
      restTimer = null;
      // A later cue moved the end while this timer was waiting.
      if (performance.now() < quietAt) armRest(ac);
      else void ac.suspend().catch(() => {});
    },
    Math.max(0, quietAt - performance.now()),
  );
}

/**
 * Let the context rest once its clock passes `until` (in `ac.currentTime`
 * seconds: when the cue just scheduled stops sounding). A cue scheduled in
 * the meantime keeps it awake until that one ends instead.
 */
export function restAfter(ac: AudioContext, until: number): void {
  const end = performance.now() + Math.max(0, until - ac.currentTime) * 1000 + REST_TAIL_MS;
  if (end > quietAt) quietAt = end;
  armRest(ac);
}
