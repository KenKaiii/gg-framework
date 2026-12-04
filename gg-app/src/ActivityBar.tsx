import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TaskActivity } from "./task-activity";
import { theme } from "./theme";
import { StatusGlyph, type SessionStatus } from "./StatusGlyph";
import { ShimmerText } from "./ShimmerText";
import { outcomePhrase } from "./activity-copy";
import { useMotionLevel } from "./window-motion";
import type { FixAllBadge } from "./fix-all";

/**
 * Idle-line variations for the ready state — rotated so the quiet line under
 * the transcript isn't always the same "Ready for work". Re-rolled each time
 * the bar returns to the bare idle state (never the same phrase twice in a
 * row). Tone: deadpan, a little self-deprecating about being an idle AI —
 * funny like the wake screen, never meme-speak. The original stays first.
 */
const READY_PHRASES = [
  "Ready for work",
  "Ready when you are",
  "Your move",
  "Standing by. Obviously.",
  "Waiting on you, as usual",
  "Doing nothing, expertly",
  "Napping, but professionally",
  "Polishing my tokens",
  "Idling at 0 tokens/sec",
  "Stretching my context window",
] as const;

function pickReadyPhrase(exclude?: string): string {
  const pool = exclude ? READY_PHRASES.filter((p) => p !== exclude) : READY_PHRASES;
  return pool[Math.floor(Math.random() * pool.length)] ?? "Ready for work";
}

export function formatElapsed(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r > 0 ? `${m}m ${r}s` : `${m}m`;
}

export function formatTokenCount(n: number): string {
  if (n >= 1000) {
    const k = n / 1000;
    return k % 1 === 0 ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(n);
}

const TOKEN_TOTAL = new Intl.NumberFormat("en-US");

/** An exact output-token total: "25,734 tok". */
export function formatTokenTotal(n: number): string {
  return `${TOKEN_TOTAL.format(Math.max(0, Math.round(n)))} tok`;
}

/** Keep a well at least as wide as the widest value it has shown this run. */
function growWell(el: HTMLElement | null, widest: { current: number }): void {
  if (!el) return;
  el.style.minWidth = "";
  const natural = Math.ceil(el.getBoundingClientRect().width);
  // A hidden well (narrow window) measures 0; keep what it already had.
  if (natural === 0) {
    if (widest.current > 0) el.style.minWidth = `${widest.current}px`;
    return;
  }
  widest.current = Math.max(widest.current, natural);
  el.style.minWidth = `${widest.current}px`;
}

/**
 * Elapsed time and output tokens, each in a sunk well pinned right. A well
 * starts snug and only widens when its value needs more room, never shrinking
 * back mid-run ("10m" after "9m 59s" would otherwise jump), so the row's right
 * edge never moves. Tokens are exact and roll up to each new total, since
 * they arrive a whole turn at a time.
 */
export function ActivityMeta({
  elapsedMs,
  tokens,
}: {
  elapsedMs: number;
  tokens: number;
}): React.ReactElement {
  const motion = useMotionLevel();
  const timeRef = useRef<HTMLSpanElement>(null);
  const tokRef = useRef<HTMLSpanElement>(null);
  const tokText = useRef<HTMLSpanElement>(null);
  const timeWidest = useRef(0);
  const tokWidest = useRef(0);
  const lastElapsed = useRef(elapsedMs);
  const shown = useRef(tokens);
  const shownLength = useRef(0);
  // The count's text is written directly while it rolls; React only sets the
  // first value, so a clock tick mid-roll never snaps it to the target.
  const [initialTokens] = useState(() => formatTokenTotal(tokens));

  useLayoutEffect(() => {
    // A clock that went backwards is a new run: let both wells start snug again.
    if (elapsedMs < lastElapsed.current) {
      timeWidest.current = 0;
      tokWidest.current = 0;
      shownLength.current = 0;
    }
    lastElapsed.current = elapsedMs;
    growWell(timeRef.current, timeWidest);
    growWell(tokRef.current, tokWidest);
  }, [elapsedMs]);

  useEffect(() => {
    const paint = (n: number): void => {
      shown.current = n;
      const text = formatTokenTotal(n);
      if (tokText.current) tokText.current.textContent = text;
      if (text.length !== shownLength.current) {
        shownLength.current = text.length;
        growWell(tokRef.current, tokWidest);
      }
    };
    const from = shown.current;
    const animate =
      motion === "full" &&
      tokens > from &&
      !(typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (!animate) {
      if (tokens < from) tokWidest.current = 0;
      paint(tokens);
      return;
    }
    // Bigger jumps roll a little longer, never past 1.6s.
    const duration = Math.min(1600, 450 + Math.log10(tokens - from + 1) * 260);
    const start = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / duration);
      paint(from + (tokens - from) * (1 - Math.pow(1 - t, 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [tokens, motion]);

  return (
    <span className="activity-meta dissolve-in">
      <span ref={timeRef} className="well activity-elapsed" title="Elapsed time">
        {formatElapsed(elapsedMs)}
      </span>
      {/* Held in place before the first count, so its arrival moves nothing. */}
      <span
        ref={tokRef}
        className="well activity-token-count"
        title="Output tokens"
        style={tokens > 0 ? undefined : { visibility: "hidden" }}
      >
        <span ref={tokText}>{initialTokens}</span>
      </span>
    </span>
  );
}

interface Props {
  running: boolean;
  /** Event-grounded whole-task progress and final outcome. */
  activity?: TaskActivity;
  /** Cancellation was requested and is awaiting provider settlement. */
  cancelling?: boolean;
  /**
   * When the current run began, kept by the caller, so the timer survives the
   * bar remounting instead of restarting from zero.
   */
  runStartedAt?: number | null;
  /** Accumulated output tokens for the current/just-finished run. */
  tokens: number;
  /** Done-status phrase shown when a run just finished (e.g. "Brewed up a response in 12s"). */
  doneStatus: string | null;
  /** True while the model is actively emitting reasoning/thinking. */
  isThinking: boolean;
  /** Timestamp (ms) the current thinking span began, or null when not thinking. */
  thinkingStartTs: number | null;
  /** Completed thinking time (ms) from earlier spans in this run. */
  thinkingAccumMs: number;
  /** Total steps in the approved plan (0 = no plan tracking). */
  planTotal?: number;
  /** Completed plan steps so far. */
  planDone?: number;
  /** A Fix all run's badge: shown whether or not the agent is working, until dismissed. */
  fixes?: FixAllBadge | null;
  /** The Fixes panel is open. */
  fixesOpen?: boolean;
  onOpenFixes?: () => void;
  /** The session is still opening: hold the row's space, show nothing yet. */
  opening?: boolean;
}

// Keep the visible rail terse without discarding the event model's richer context.
const SHORT_LABELS: Record<string, string> = {
  "Working on your request…": "Working…",
  "Working through your request…": "On it…",
  "Continuing with your request…": "Continuing…",
  "Reasoning through the next step…": "Reasoning…",
  "Writing a response…": "Writing…",
  "Putting the response into words…": "Composing…",
  "Composing the response…": "Drafting…",
  "Reading the relevant code…": "Reading code…",
  "Looking through the code…": "Browsing code…",
  "Examining the code…": "Examining code…",
  "Making the changes…": "Editing…",
  "Editing the code…": "Updating code…",
  "Applying the changes…": "Applying changes…",
  "Consulting reference material…": "Reading references…",
  "Coordinating agent work…": "Agents working…",
  "Checking background work…": "Checking progress…",
  "Working through a command…": "Executing…",
  "Checking the changes…": "Checking…",
  "Running verification…": "Verifying…",
  "Reviewing the work…": "Reviewing…",
  "Applying Ken’s corrections…": "Fixing review notes…",
  "Preparing Ken’s review…": "Review starting…",
  "Keeping the task context…": "Saving context…",
  "Continuing the task…": "Continuing…",
  "Continuing with your decision…": "Continuing…",
  "Question closed · checking next step…": "Resuming…",
  "Your decision needed": "Needs you",
  "Plan needs your decision": "Approve plan",
  "Plan ready for review…": "Plan ready",
  "Plan approved · preparing implementation…": "Starting plan…",
  "Changed · verification incomplete": "Not verified",
  "Verification incomplete": "Not verified",
  "Done · checks passed": "Checks passed",
  "Stopped · unfinished": "Stopped",
  "Paused · review limit reached": "Review limit reached",
  "Reconnected · review latest result": "Check latest result",
  "Stopping the task…": "Stopping…",
  "Cancellation failed · task still running": "Stop failed",
};

/** The existing animated row now represents a whole task, including Ken's review. */
export function ActivityBar({
  running,
  activity,
  runStartedAt = null,
  cancelling = false,
  tokens,
  doneStatus,
  planTotal = 0,
  planDone = 0,
  fixes = null,
  fixesOpen = false,
  onOpenFixes,
  opening = false,
}: Props): React.ReactElement {
  // Real times from the first frame: a restored run never flashes "0s".
  const [now, setNow] = useState(() => Date.now());
  const [fallbackStart, setFallbackStart] = useState(
    () => activity?.startedAt ?? runStartedAt ?? Date.now(),
  );
  const rootRef = useRef<HTMLDivElement>(null);
  // Appearing with a session: the bar fades in once, as a whole, while its
  // label, timer and plan badge show as they are instead of replaying their
  // entrances. Endless loops (the working ring, the shimmer) carry on.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (opening || !root || typeof root.getAnimations !== "function") return;
    for (const animation of root.getAnimations({ subtree: true })) {
      const effect = animation.effect;
      if (!effect || (effect instanceof KeyframeEffect && effect.target === root)) continue;
      if (Number.isFinite(effect.getComputedTiming().endTime)) animation.finish();
    }
  }, [opening]);
  const [readyPhrase, setReadyPhrase] = useState(() => pickReadyPhrase());
  const hasActivity = activity !== undefined && activity.phase !== "idle";
  const starting = running && typeof activity?.endedAt === "number";
  const active =
    starting ||
    (hasActivity ? activity.phase === "working" || activity.phase === "reviewing" : running);
  const bareIdle = !active && !hasActivity && !doneStatus;
  const startedAt = activity?.startedAt;
  const motion = useMotionLevel();
  useEffect(() => {
    if (bareIdle) setReadyPhrase((cur) => pickReadyPhrase(cur));
  }, [bareIdle]);
  useEffect(() => {
    if (active) setFallbackStart(startedAt ?? runStartedAt ?? Date.now());
  }, [active, startedAt, runStartedAt]);
  // The elapsed clock keeps counting in a visible background window (it's
  // status, not decoration); a hidden window skips the ticks and catches up
  // the moment it's shown.
  const clockLive = active && motion !== "off";
  useEffect(() => {
    if (!clockLive) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [clockLive]);

  // The status column, as in the sidebar: working, needs you, failed, done.
  const leadStatus: SessionStatus = active
    ? "run"
    : activity?.phase === "attention" || activity?.phase === "unverified"
      ? "ask"
      : activity?.phase === "failed"
        ? "bad"
        : activity?.phase === "done" || doneStatus
          ? "ok"
          : "idle";

  const totalTokens = hasActivity ? activity.tokens : tokens;
  const elapsed =
    hasActivity && activity.startedAt !== null
      ? Math.max(0, (activity.endedAt ?? now) - activity.startedAt)
      : Math.max(0, now - fallbackStart);
  // The Studio's greys: the lead mark (ring, check, ?, ×) says how it went;
  // anything that needs a look reads a step brighter, never in colour.
  const tone = starting
    ? theme.textMuted
    : activity?.phase === "failed" ||
        activity?.label === "Cancellation failed · task still running" ||
        activity?.connectionLost ||
        activity?.label === "Retrying…" ||
        ["attention", "unverified", "stopped"].includes(activity?.phase ?? "")
      ? theme.text
      : activity?.phase === "done"
        ? theme.textSecondary
        : theme.textMuted;
  const fullLabel = cancelling
    ? "Stopping the task…"
    : starting
      ? "Starting…"
      : hasActivity
        ? activity.label
        : active
          ? "Working on your request…"
          : doneStatus
            ? "Response ready"
            : readyPhrase;
  const label =
    (!active && outcomePhrase(fullLabel, activity?.startedAt ?? 0, activity?.verifiedChecks)) ||
    SHORT_LABELS[fullLabel] ||
    fullLabel;

  return (
    <div
      ref={rootRef}
      className={opening ? "task-activity" : "task-activity dissolve-in"}
      data-phase={activity?.phase ?? (running ? "working" : "idle")}
      aria-hidden={opening || undefined}
      style={opening ? { visibility: "hidden" } : undefined}
    >
      <div className={`statusrow${active ? " running" : ""}`}>
        <div className="activity-summary">
          <span
            className="statusrow-left"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            title={activity?.detail || undefined}
          >
            {/* The status column: the working ring, or ✓ once a reply is in. */}
            {/* Idle has no mark, so its words start at the bar's edge. */}
            {leadStatus !== "idle" && <StatusGlyph status={leadStatus} />}
            {/* Remount only the label when its meaning changes. Timer/token
                updates must not restart the reveal or the running orb. */}
            <span key={`${active}:${label}`} className="activity-label-reveal" title={label}>
              {active ? (
                <ShimmerText base={tone} bright={theme.text}>
                  {label}
                </ShimmerText>
              ) : (
                <span style={{ color: bareIdle ? theme.textMuted : tone }}>{label}</span>
              )}
            </span>
            {!active && activity?.workspaceWarning && (
              <span className="activity-workspace-warning" style={{ color: theme.text }}>
                {activity.workspaceWarning}
              </span>
            )}
          </span>
          {(active || hasActivity) && !starting && (
            <ActivityMeta elapsedMs={elapsed} tokens={totalTokens} />
          )}
        </div>
        {active && planTotal > 0 && planDone < planTotal && (
          // One bar and a count, whatever the plan's length: twenty steps
          // must not mean twenty blocks.
          <span
            className="plan-steps-running dissolve-in"
            title={`Plan: step ${planDone + 1} of ${planTotal}`}
          >
            <span className="plan-steps-badge">
              <span className="plan-steps-word">Plan</span>
              <span
                className="plan-steps-bar"
                aria-hidden="true"
                style={{ "--p": Math.round((planDone / planTotal) * 100) } as React.CSSProperties}
              />
              <span className="plan-steps-count">
                {planDone}/{planTotal}
              </span>
            </span>
          </span>
        )}
        {fixes && <FixesBadge badge={fixes} open={fixesOpen} onOpen={onOpenFixes} />}
      </div>
    </div>
  );
}

/** Fix all's progress, the Plan badge's anatomy as a key that opens the Fixes panel. */
function FixesBadge({
  badge,
  open,
  onOpen,
}: {
  badge: FixAllBadge;
  open: boolean;
  onOpen?: () => void;
}): React.ReactElement {
  const spoken = [
    "Fixes",
    badge.text,
    badge.setAside > 0 && !badge.finished ? `${badge.setAside} set aside` : null,
    badge.word,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <button
      type="button"
      className="plan-steps-running fixes-badge dissolve-in"
      data-tone={badge.tone}
      title={badge.title}
      aria-label={`${spoken}. Show details`}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={onOpen}
    >
      <span className="plan-steps-badge">
        <span className="plan-steps-word">Fixes</span>
        {badge.status === "done" && <StatusGlyph status="ok" size={12} />}
        {badge.progress !== null && (
          <span
            className="plan-steps-bar"
            aria-hidden="true"
            style={{ "--p": Math.round(badge.progress * 100) } as React.CSSProperties}
          />
        )}
        {badge.text && <span className="plan-steps-count">{badge.text}</span>}
        {badge.setAside > 0 && !badge.finished && (
          <span className="fixes-note">{badge.setAside} set aside</span>
        )}
        {badge.word && <span className="fixes-note">{badge.word}</span>}
      </span>
    </button>
  );
}
