import { useEffect, useRef, useState } from "react";
import { nextSteps, type NextStep, type NextStepsSource } from "./agent";
import { Modal } from "./Modal";
import "./NextSteps.css";

export function NextSteps({
  source,
  disabled,
  onClose,
}: {
  source: NextStepsSource;
  disabled: boolean;
  onClose: () => void;
}) {
  const [steps, setSteps] = useState<NextStep[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const polling = steps?.some((s) => s.status === "waiting" || s.status === "running");
  const initial = !steps;
  useEffect(() => {
    if (busy || (!initial && !polling)) return;
    let stopped = false;
    let timer: number;
    async function load() {
      try {
        const result = await nextSteps({ ...source, action: "list" });
        if (stopped || submitting.current) return;
        setSteps(result.steps);
        setError("");
        if (!polling || !result.steps.some((s) => s.status === "waiting" || s.status === "running"))
          return;
      } catch {
        if (stopped) return;
        setError(
          initial
            ? "This reply is no longer available. Try a recent reply in this session."
            : "Couldn’t refresh progress. Retrying…",
        );
        if (initial) return;
      }
      timer = window.setTimeout(load, 1500);
    }
    if (initial) void load();
    else timer = window.setTimeout(load, 1500);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [source, busy, initial, polling]);

  const ready =
    !busy &&
    !disabled &&
    selected.length > 0 &&
    steps?.every(
      (s) =>
        !selected.includes(s.id) ||
        (s.status === "available" && (!s.after || selected.includes(s.after))),
    );
  async function run(background: boolean) {
    if (!ready || submitting.current || (background && !confirmed)) return;
    submitting.current = true;
    setBusy(true);
    setConfirmed(false);
    setError("");
    try {
      const result = await nextSteps(
        background
          ? { ...source, selected, action: "background", confirmExtraUsage: true }
          : { ...source, selected, action: "here" },
      );
      setSteps(result.steps);
      setSelected([]);
      if (!background) onClose();
    } catch {
      setError(
        background
          ? "Couldn’t confirm the launch. Reopen to check progress. Background work needs a Git commit and an available model without a paid-mode prompt."
          : "Couldn’t confirm the send. Check the conversation before retrying.",
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal title="Next steps" className="next-steps" onClose={onClose}>
      <div className="next-steps-list">
        {error && <p role="alert">{error}</p>}
        {initial && !error && <p role="status">Reading this reply…</p>}
        {steps?.length === 0 && <p>No explicit next steps found in this reply.</p>}
        {!!steps?.length && (
          <>
            <p>Choose steps from this reply. Include any required steps in the same run.</p>
            {steps.map((step) => (
              <label key={step.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(step.id)}
                  disabled={busy || step.status !== "available"}
                  onChange={(e) => {
                    setConfirmed(false);
                    setSelected(
                      e.target.checked
                        ? [...selected, step.id]
                        : selected.filter((id) => id !== step.id),
                    );
                  }}
                />
                <span>
                  {step.id}. {step.text}
                  {step.after && <small>Requires step {step.after}</small>}
                  {step.status !== "available" && (
                    <small role="status">
                      {step.status}
                      {step.branch && ` on ${step.branch}`}
                    </small>
                  )}
                </span>
              </label>
            ))}
            {steps.some((s) => s.status === "available") && (
              <>
                <p>
                  Run here sends one message without changing your draft. Background tasks start
                  from the latest Git commit, without local edits. Independent tasks use separate
                  worktrees. Dependent tasks share one and wait for success.
                </p>
                <label>
                  <input
                    type="checkbox"
                    disabled={!ready}
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  Allow extra model usage for {selected.length} background{" "}
                  {selected.length === 1 ? "task" : "tasks"}
                </label>
                {disabled && (
                  <p role="status">Wait for this session to finish before starting more work.</p>
                )}
                <div className="next-steps-actions">
                  <button
                    className="key"
                    type="button"
                    disabled={!ready}
                    onClick={() => void run(false)}
                  >
                    Run here
                  </button>
                  <button
                    className="key"
                    type="button"
                    disabled={!ready || !confirmed}
                    onClick={() => void run(true)}
                  >
                    Run in background
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
