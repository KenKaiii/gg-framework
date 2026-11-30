import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUpIcon } from "@phosphor-icons/react";
import { useDialogFocus } from "./dialog-focus";
import { theme } from "./theme";
import { Markdown } from "./Markdown";
import { ShimmerText } from "./ShimmerText";
import { CritterLine } from "./CritterLine";
import { PAYOFF_MS, PlanCrew, stepItemsIn, type CrewHover, type CrewOutcome } from "./PlanCrew";
import { CRITTERS, hashKey, pickCritter } from "./critter-sprites";
import { countPlanSteps } from "./plan-steps";
import { autosizeComposer } from "./composer-autosize";

interface Props {
  /** Plan markdown to review. */
  content: string;
  /** True while Autopilot Ken is reviewing this plan himself. The decision
   *  stays live: a manual Accept/Feedback/Reject always overrides Ken (the
   *  sidecar's generation guard discards his stale verdict). */
  kenReviewing?: boolean;
  onAccept: () => void;
  onFeedback: (feedback: string) => void;
  onReject: () => void;
  /** The decided box has played out (payoff, then dissolve): it can go. */
  onDone?: () => void;
  /** Injected for tests; defaults to Math.random (critter crew, terrain, intro). */
  random?: () => number;
}

/** Longest the exit dissolve may keep the box up if `animationend` never fires.
 *  Must stay longer than `--dur-plan-out` in App.css; scripts/motion-tokens.test.mjs enforces it. */
const EXIT_FALLBACK_MS = 420;

/** The status line while a decision's payoff plays. */
const OUTCOME_LINE: Readonly<Record<CrewOutcome, string>> = {
  accept: "Plan approved. The crew is on it",
  reject: "Plan rejected",
  feedback: "Sending your notes",
};

const INTRO_LINES = [
  "A critter drafted your plan. Have a read",
  "Fresh plan, hot off the critter press",
  "The critters sketched this out for you",
  "Here's the plan the critters put together",
] as const;

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Full-window plan review shown on plan_exit. Laid out like the chat itself so
 * it reads as part of the workspace: a header strip, the plan where the
 * transcript sits, a critter crew above the deck, and the workspace deck with
 * the feedback box and the decision keys (Reject / Accept) beside send. It
 * dissolves in. A decision runs the moment it's chosen (so it reaches this
 * conversation even if the window switches), then the crew plays it out and
 * the box dissolves.
 */
export function PlanReviewModal({
  content,
  kenReviewing = false,
  onAccept,
  onFeedback,
  onReject,
  onDone,
  random = Math.random,
}: Props): React.ReactElement {
  const [feedback, setFeedback] = useState("");
  // Dissolving out after a decision.
  const [leaving, setLeaving] = useState(false);
  // The decision whose payoff the crew is playing, before the dissolve.
  const [outcome, setOutcome] = useState<CrewOutcome | null>(null);
  const [hover, setHover] = useState<CrewHover>(null);
  const [hotStep, setHotStep] = useState(-1);
  const decidedRef = useRef(false);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  const finish = useCallback((): void => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDoneRef.current?.();
  }, []);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<HTMLDivElement>(null);
  const locked = outcome !== null || leaving;
  // No Escape handler: every outcome here (accept, revise, reject) is a real
  // decision, so Escape must not quietly pick one.
  useDialogFocus(dialogRef);

  const [seed] = useState(() => Math.floor(random() * 0x7fffffff).toString(36));
  // A small crew on the plan's floor while it waits for you.
  const [planCrew] = useState(() =>
    [...CRITTERS]
      .map((c) => ({ id: c.id, k: random() }))
      .sort((a, b) => a.k - b.k)
      .slice(0, 4)
      .map((c) => c.id),
  );
  const critter = useMemo(() => pickCritter(undefined, `plan-review:${seed}`, new Set()), [seed]);
  const intro = INTRO_LINES[hashKey(seed) % INTRO_LINES.length] ?? INTRO_LINES[0];
  const steps = useMemo(() => countPlanSteps(content), [content]);
  const stepsLabel = steps > 0 ? `${steps} step${steps === 1 ? "" : "s"}` : null;

  useLayoutEffect(() => {
    autosizeComposer(inputRef.current, null);
  }, [feedback]);

  // The box goes once the dissolve lands; the fallback covers a skipped
  // animation (hidden window, animations disabled) so it never hangs.
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(finish, EXIT_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [leaving, finish]);

  // The crew plays the decision's payoff, then the review dissolves out. A
  // timer, not the canvas, so a hidden window never holds the box up.
  useEffect(() => {
    if (!outcome) return;
    const timer = window.setTimeout(() => setLeaving(true), PAYOFF_MS[outcome]);
    return () => window.clearTimeout(timer);
  }, [outcome]);

  const decide = (kind: CrewOutcome, run: () => void): void => {
    if (decidedRef.current) return;
    decidedRef.current = true;
    run();
    if (prefersReducedMotion()) {
      finish();
      return;
    }
    setHover(null);
    setOutcome(kind);
  };

  const trimmed = feedback.trim();
  const sendFeedback = (): void => {
    if (trimmed) decide("feedback", () => onFeedback(trimmed));
  };
  // Pointing at a step lights its stake on the floor.
  const pointAt = (target: EventTarget): void => {
    const li = target instanceof Element ? target.closest("li") : null;
    const index = li ? stepItemsIn(docRef.current).indexOf(li as HTMLLIElement) : -1;
    setHotStep((current) => (current === index ? current : index));
  };
  const hoverKey = (key: Exclude<CrewHover, null>) => ({
    onPointerEnter: () => setHover(key),
    onPointerLeave: () => setHover((h) => (h === key ? null : h)),
    onFocus: () => setHover(key),
    onBlur: () => setHover((h) => (h === key ? null : h)),
  });

  return (
    <div
      ref={dialogRef}
      className={`plan-review${leaving ? " leaving" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Review plan"
      tabIndex={-1}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && e.animationName === "plan-dissolve-out" && leaving)
          finish();
      }}
    >
      <header className="plan-review-head" data-tauri-drag-region>
        <span className="plan-review-title" data-tauri-drag-region>
          Plan review
        </span>
        {stepsLabel && (
          <span className="plan-review-steps" data-tauri-drag-region>
            {stepsLabel}
          </span>
        )}
      </header>

      <div ref={bodyRef} className="plan-review-body" role="region" aria-label="Plan" tabIndex={0}>
        <div className="plan-review-intro">
          <CritterLine critter={critter} tone="working" text={intro} />
        </div>
        <div
          ref={docRef}
          className="plan-review-doc"
          onPointerOver={(e) => pointAt(e.target)}
          onPointerLeave={() => setHotStep(-1)}
        >
          <Markdown>{content || "_(plan is empty)_"}</Markdown>
        </div>
      </div>

      {/* The workspace's own deck, plan-mode dashed, so the decision reads as
          the next step of the chat. Accept and Reject are keys beside send,
          where Enhance sits in the chat. */}
      <div className="plan-review-dock">
        <div className="plan-review-lane">
          <PlanCrew
            critters={planCrew}
            steps={steps}
            hotStep={hotStep}
            hover={hover}
            outcome={outcome}
            scrollRef={bodyRef}
            random={random}
          />
        </div>
        <div className="deck plan-review-deck" data-plan-mode>
          <div className="deck-main">
            <div className="deck-status">
              <div className="task-activity" data-phase="attention">
                <div className="statusrow">
                  <div className="activity-summary">
                    <span
                      className="statusrow-left"
                      role="status"
                      aria-live="polite"
                      aria-atomic="true"
                    >
                      <span className="activity-label-reveal">
                        {outcome ? (
                          <span className="plan-review-call">{OUTCOME_LINE[outcome]}</span>
                        ) : kenReviewing ? (
                          <ShimmerText base={theme.ken} bright={theme.text}>
                            Ken is reviewing it. Your call still wins
                          </ShimmerText>
                        ) : (
                          <span className="plan-review-call">Your call on the plan</span>
                        )}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
              <span className="deck-flag">Plan mode</span>
            </div>
            <div className="deck-compose">
              <div className="inputwrap">
                <div className="inputrow">
                  <div className="input-stack">
                    {/* Initial focus: typing feedback is the likeliest next move, and an
                        Enter already in flight from the chat composer lands here, where
                        an empty draft does nothing, instead of on Accept. */}
                    <textarea
                      ref={inputRef}
                      className="input"
                      rows={1}
                      value={feedback}
                      aria-label="Feedback on the plan"
                      placeholder="Tell GG what to change in the plan…"
                      readOnly={locked}
                      data-modal-initial-focus
                      onChange={(e) => setFeedback(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          sendFeedback();
                        }
                      }}
                    />
                  </div>
                  <div className="inputactions-trailing">
                    <button
                      type="button"
                      className="key key-sm plan-review-reject"
                      disabled={locked}
                      onClick={() => decide("reject", onReject)}
                      {...hoverKey("reject")}
                    >
                      Reject
                    </button>
                    {/* One primary at a time: Accept leads until there is feedback
                        to send, then send does. */}
                    <button
                      type="button"
                      className={`key key-sm plan-review-accept${trimmed ? "" : " primary"}`}
                      disabled={locked}
                      onClick={() => decide("accept", onAccept)}
                      {...hoverKey("accept")}
                    >
                      Accept plan
                    </button>
                    <button
                      type="button"
                      className="icon-circle icon-circle-primary"
                      title="Send feedback (Enter)"
                      aria-label="Send feedback"
                      disabled={!trimmed || locked}
                      onClick={sendFeedback}
                    >
                      <ArrowUpIcon size={16} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
