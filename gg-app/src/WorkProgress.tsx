import { useId, useRef, useState } from "react";
import type { WorkUpdate } from "./agent";
import { formatElapsed } from "./activity-format";
import { useAnimatedHeight } from "./animated-height";
import { Icon } from "./Icon";
import { StatusGlyph } from "./StatusGlyph";
import "./WorkProgress.css";

export interface WorkingPlan {
  done: number;
  total: number;
  steps?: readonly string[];
}

type Phase = "Done" | "Now" | "Next";

function Mark({ phase }: { phase: Phase }): React.ReactElement {
  return (
    <span className="work-mark" aria-hidden="true">
      {phase === "Now" ? (
        <StatusGlyph status="run" />
      ) : (
        <Icon name={phase === "Done" ? "checked" : "circle"} />
      )}
    </span>
  );
}

export function WorkProgress({
  startedAt,
  clock,
  activity,
  updates,
  plan,
}: {
  startedAt: number;
  clock: number;
  activity: string;
  updates: readonly WorkUpdate[];
  plan: WorkingPlan | null;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const details = useId();
  const latest = updates[updates.length - 1];
  let lastResult: WorkUpdate | undefined;
  for (let i = updates.length - 1; i >= 0 && !lastResult; i--) {
    if (updates[i]?.done) lastResult = updates[i];
  }
  // A plan marker can arrive before the agent updates its description.
  const current =
    latest?.planDone === undefined || latest.planDone === (plan?.done ?? 0) ? latest : undefined;
  const index = plan?.done ?? 0;
  const steps = plan?.steps ?? [];
  const done = plan && lastResult?.planDone !== index ? steps[index - 1] : lastResult?.done;
  const now = current?.now ?? (steps[index] || activity);
  const next = current?.next ?? steps[index + 1];
  // Done and Next, unless the plan list below already says them.
  const around: [Phase, string][] = [];
  if (done?.trim() && !steps.includes(done)) around.push(["Done", done]);
  if (next?.trim() && !steps.includes(next)) around.push(["Next", next]);
  const captureHeight = useAnimatedHeight(root, open, `${done ?? ""}\n${now}\n${next ?? ""}`);
  const expandable = steps.length > 0 || updates.length > 0;
  const line = (
    <>
      <span className="work-mark" aria-hidden="true">
        <StatusGlyph status="run" size={12} />
      </span>
      <span className="work-description">{now}</span>
      <span className="work-meta">
        {plan && (
          <>
            <span className="working-step">
              {index < plan.total
                ? `step ${index + 1} of ${plan.total}`
                : `${index} of ${plan.total} complete`}
            </span>
            <span aria-hidden="true">·</span>
          </>
        )}
        <span className="working-time">{formatElapsed(clock - startedAt)}</span>
      </span>
    </>
  );
  return (
    <div ref={root} className="working-line work-progress" data-state="working" data-who="gg">
      <span className="sr-only" role="status">{`Now: ${now}`}</span>
      {expandable ? (
        <button
          type="button"
          className="tool-block-head work-line"
          aria-expanded={open}
          aria-controls={open ? details : undefined}
          onClick={() => {
            captureHeight();
            setOpen(!open);
          }}
        >
          {line}
          <span className="work-mark" aria-hidden="true">
            <Icon
              name="chevr"
              size={12}
              className={open ? "tool-chevron is-open" : "tool-chevron"}
            />
          </span>
        </button>
      ) : (
        <div className="work-line">{line}</div>
      )}
      {open && expandable && (
        <div
          id={details}
          className="work-details"
          role="region"
          aria-label="Work progress"
          tabIndex={0}
          onWheel={(event) => {
            const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
            if (
              (event.deltaY < 0 && scrollTop > 0) ||
              (event.deltaY > 0 && scrollTop + clientHeight < scrollHeight)
            )
              event.stopPropagation();
          }}
        >
          {around.length > 0 && (
            <div className="work-around">
              {around.map(([phase, text]) => (
                <div key={phase} className="work-row" data-phase={phase}>
                  <Mark phase={phase} />
                  <span className="work-label">{phase}</span>
                  <span>{text}</span>
                </div>
              ))}
            </div>
          )}
          {steps.length > 0 && (
            <ol aria-label="Plan steps">
              {steps.map((text, i) => {
                const phase = i < index ? "Done" : i === index ? "Now" : "Next";
                return (
                  <li key={i} data-phase={phase} aria-current={i === index ? "step" : undefined}>
                    <Mark phase={phase} />
                    <span>
                      <span className="sr-only">{phase}: </span>
                      {i + 1}. {text || `Step ${i + 1}`}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {updates.length > 0 && (
            <ol aria-label="Update history">
              {updates.map((entry, i) => (
                <li key={i}>
                  <span className="work-stamp">
                    {formatElapsed(Math.max(0, entry.at - startedAt))}
                  </span>
                  <span>
                    {entry.done && (
                      <>
                        {entry.done}
                        <br />
                      </>
                    )}
                    {entry.now}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
