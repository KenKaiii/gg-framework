import { useCallback, useId, useMemo, useRef, useState } from "react";
import { killTask, type BackgroundTask } from "./agent";
import { useAnimatedHeight } from "./animated-height";
import { useRememberedToggle } from "./remembered-toggle";
import { formatRunFor, useNow } from "./run-clock";
import { SolarIcon } from "./SolarIcon";
import { toast } from "./toast";
import { prefersReducedMotion } from "./transcript-motion";
import { usePresenceList } from "./usePresenceList";
import { waitingItems, type WaitingHelper } from "./waiting-items";
import "./WaitingStrip.css";

// Matches --dur-row and useAnimatedHeight; the rows stay through the fold.
const FOLD_EXIT_MS = 220;
const OPEN = ["rows"] as const;
const CLOSED = [] as const;

function firstLine(command: string): string {
  return command.split("\n")[0] ?? command;
}

/** What's still going or needs a look, folded into one line above the message box. */
export function WaitingStrip({
  plan,
  tasks,
  helpers,
  onOpenDetails,
}: {
  plan: { total: number; done: ReadonlySet<number>; steps: readonly string[] } | null;
  tasks: readonly BackgroundTask[];
  helpers: readonly WaitingHelper[];
  /** Open the full background tasks panel. */
  onOpenDetails: () => void;
}): React.ReactElement | null {
  const [open, setOpen] = useRememberedToggle("gg.waiting.open", false);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [showFinished, setShowFinished] = useState(false);
  const waiting = useMemo(
    () => waitingItems({ plan, tasks, helpers, dismissed }),
    [plan, tasks, helpers, dismissed],
  );
  const bodyRef = useRef<HTMLDivElement>(null);
  const capture = useAnimatedHeight(bodyRef, open, open ? waiting : null);
  const immediate = prefersReducedMotion() || typeof Element.prototype.animate !== "function";
  const rows = usePresenceList(open ? OPEN : CLOSED, (key) => key, immediate ? 0 : FOLD_EXIT_MS);
  const leaving = rows[0]?.leaving ?? false;
  const bodyId = useId();
  const now = useNow(open && waiting.running.length > 0);

  const dismiss = useCallback(
    (...keys: string[]) => {
      capture();
      setDismissed((was) => new Set([...was, ...keys]));
    },
    [capture],
  );
  const stop = (task: BackgroundTask): void => {
    void killTask(task.id).then((res) => {
      // A process the user stopped exits non-zero; don't list it as failed.
      if (res.ok) dismiss(task.id);
      else toast(`Couldn't stop the process: ${res.error}`, "error");
    });
  };

  if (waiting.empty) return null;
  const shown = open || leaving;
  return (
    <section className="waiting" aria-label="What's waiting">
      <button
        type="button"
        className="waiting-head"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => {
          capture();
          setOpen((was) => !was);
        }}
      >
        <SolarIcon name="chevr" className="waiting-chev" />
        <span className="waiting-summary">{waiting.summary}</span>
      </button>
      <div
        id={bodyId}
        ref={bodyRef}
        className="waiting-body"
        style={{ height: open ? undefined : 0 }}
        hidden={!open && (immediate || rows.length === 0)}
        aria-hidden={!open}
        inert={!open}
      >
        {shown && (
          <div className="waiting-rows">
            {waiting.plan && (
              <div className="waiting-group">
                <div className="waiting-group-head">
                  <span className="waiting-group-title">Plan</span>
                  <span className="waiting-group-meta">
                    {waiting.plan.done} of {waiting.plan.total} done
                  </span>
                </div>
                {waiting.plan.complete ? (
                  <div className="waiting-row">
                    <span className="waiting-mark" data-state="done" aria-hidden="true">
                      <SolarIcon name="check" size={12} />
                    </span>
                    <span className="waiting-main">All done</span>
                    <button
                      type="button"
                      className="waiting-act"
                      onClick={() => dismiss(waiting.plan!.key)}
                    >
                      Dismiss
                    </button>
                  </div>
                ) : (
                  <ol className="waiting-steps">
                    {waiting.plan.steps.map((step) => (
                      <li
                        key={step.n}
                        className="waiting-row"
                        data-state={step.state}
                        aria-current={step.state === "current" ? "step" : undefined}
                      >
                        <span className="waiting-mark" data-state={step.state} aria-hidden="true">
                          {step.state === "done" ? <SolarIcon name="check" size={12} /> : step.n}
                        </span>
                        <span className="waiting-main" title={step.title}>
                          {step.title}
                        </span>
                        <span className="sr-only">
                          {step.state === "done"
                            ? " (done)"
                            : step.state === "current"
                              ? " (in progress)"
                              : ""}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
            {waiting.running.length > 0 && (
              <div className="waiting-group">
                <div className="waiting-group-head">
                  <span className="waiting-group-title">Running</span>
                  <button type="button" className="waiting-act" onClick={onOpenDetails}>
                    Details
                  </button>
                  {waiting.running.length > 1 && (
                    <button
                      type="button"
                      className="waiting-act"
                      onClick={() => waiting.running.forEach(stop)}
                    >
                      Stop all
                    </button>
                  )}
                </div>
                <ul className="waiting-list">
                  {waiting.running.map((task) => (
                    <li key={task.id} className="waiting-row">
                      <span className="waiting-main code" title={task.command}>
                        {firstLine(task.command)}
                      </span>
                      <span className="waiting-end">{formatRunFor(now - task.startedAt)}</span>
                      <button
                        type="button"
                        className="waiting-act"
                        aria-label={`Stop ${firstLine(task.command)}`}
                        onClick={() => stop(task)}
                      >
                        Stop
                      </button>
                    </li>
                  ))}
                </ul>
                {waiting.finished.length > 0 && (
                  <>
                    <div className="waiting-row">
                      <button
                        type="button"
                        className="waiting-act waiting-more"
                        aria-expanded={showFinished}
                        onClick={() => {
                          capture();
                          setShowFinished((was) => !was);
                        }}
                      >
                        {waiting.finished.length} finished
                      </button>
                      <button
                        type="button"
                        className="waiting-act"
                        onClick={() => dismiss(...waiting.finished.map((t) => t.id))}
                      >
                        Clear
                      </button>
                    </div>
                    {showFinished && (
                      <ul className="waiting-list">
                        {waiting.finished.map((task) => (
                          <li key={task.id} className="waiting-row waiting-quiet">
                            <span className="waiting-main code" title={task.command}>
                              {firstLine(task.command)}
                            </span>
                            <span className="waiting-end">Exit 0</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            )}
            {waiting.helpers.length > 0 && (
              <div className="waiting-group">
                <div className="waiting-group-head">
                  <span className="waiting-group-title">Helpers</span>
                </div>
                <ul className="waiting-list">
                  {waiting.helpers.map((helper) => (
                    <li key={helper.id} className="waiting-row">
                      <span className="waiting-main">{helper.name}</span>
                      <span className="waiting-end waiting-step" title={helper.step ?? undefined}>
                        {helper.step ?? "Starting"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {waiting.alerts.length > 0 && (
              <div className="waiting-group">
                <div className="waiting-group-head">
                  <span className="waiting-group-title">Stopped</span>
                </div>
                <ul className="waiting-list">
                  {waiting.alerts.map((task) => (
                    <li key={task.id} className="waiting-row">
                      <span className="waiting-main code" title={task.command}>
                        {firstLine(task.command)}
                      </span>
                      <span className="waiting-end waiting-bad">Exit {task.exitCode}</span>
                      <button
                        type="button"
                        className="waiting-act"
                        aria-label={`Dismiss ${firstLine(task.command)}`}
                        onClick={() => dismiss(task.id)}
                      >
                        Dismiss
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
