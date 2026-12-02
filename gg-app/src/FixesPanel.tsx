import { useState } from "react";
import "./FeatureMap.css";
import type { FixAllControlAction, FixAllState } from "./agent";
import { FixAllBox } from "./FixAllDialog";
import { Modal } from "./Modal";
import { PAUSING, PHASE_NAMES, fixAllProgress, fixAllSummary } from "./fix-all";
import { useBoxClock } from "./fix-all-clock";

interface Props {
  state: FixAllState;
  /** Resolves to the refusal's reason, or null. */
  onControl: (
    action: FixAllControlAction,
    opts?: { confirmRestructure?: boolean },
  ) => Promise<string | null>;
  onClose: () => void;
  /** Show the run's own session (its folder and current conversation) in this window. */
  onOpen?: (worktree: string, sessionPath: string | null) => void;
}

const SHOWN_FILES = 12;

/** The run in one sentence, for screen readers (the box is drawn). */
function headline(s: FixAllState): string {
  const where = s.branch ? ` on ${s.branch}` : "";
  switch (s.status) {
    case "running":
      if (!s.branch) return "Running your checks.";
      return s.current
        ? `Fix ${s.index} of ${s.total}${s.phase ? `, ${PHASE_NAMES[s.phase].toLowerCase()}` : ""}${where}: ${s.current.title}.`
        : `Between fixes${where}.`;
    case "paused":
      return `Paused after ${fixAllSummary(s)}${where}.`;
    case "gate":
      return `${fixAllSummary(s)}${where}. Restructuring is next.`;
    case "interrupted":
      return `The app closed in the middle of fix ${s.index} of ${s.total}${where}.`;
    case "done":
      return `Finished: ${fixAllSummary(s)}${where}.`;
    case "stopped":
      return s.branch ? `Stopped: ${fixAllSummary(s)}${where}.` : "Fix all didn't start.";
    default:
      return "";
  }
}

/** Fix all's progress and controls, in the confirm's box: counts, the fix in hand, why any were set aside. */
export function FixesPanel({ state, onControl, onClose, onOpen }: Props): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const s = state;
  const finished = s.status === "done" || s.status === "stopped";
  const pausing = s.status === "running" && s.reason === PAUSING;
  const clock = useBoxClock(s.status === "running");
  const watch =
    s.worktree && s.sessionPath ? { worktree: s.worktree, sessionPath: s.sessionPath } : null;

  const act = (action: FixAllControlAction, opts?: { confirmRestructure?: boolean }) => {
    setBusy(true);
    setRefusal(null);
    void onControl(action, opts).then((reason) => {
      setBusy(false);
      setRefusal(reason);
      if (!reason && action === "stop" && finished) onClose();
    });
  };

  const key = (
    label: string,
    onClick: () => void,
    opts: { primary?: boolean; disabled?: boolean } = {},
  ) => (
    <button
      type="button"
      className={opts.primary ? "key primary" : "key"}
      disabled={busy || opts.disabled}
      onClick={onClick}
    >
      {label}
    </button>
  );

  return (
    <Modal title="Fixes" onClose={onClose} className="fixes-modal fixes-confirm">
      <div className="fixes-modal-body">
        <FixAllBox lines={fixAllProgress(s, clock)} />
        <p className="sr-only" role="status">
          {headline(s)}
        </p>
        {s.reason && !pausing && (
          <p className="fixes-box-foot" data-tone={s.status === "stopped" ? "ask" : undefined}>
            <span className="fixes-reason">{s.reason}</span>
          </p>
        )}
        {s.unchecked && (
          <p className="fixes-box-foot">
            <span className="fixes-reason">{s.unchecked}</span>
          </p>
        )}
        {s.status === "interrupted" && (
          <p className="fixes-box-foot" data-tone="ask">
            {s.discard.length > 0
              ? `Resume first undoes the unfinished fix, discarding ${s.discard.length === 1 ? "this file" : `these ${s.discard.length} files`}:`
              : "Resume first undoes the unfinished fix; it changed no files."}
          </p>
        )}
        {s.status === "interrupted" && s.discard.length > 0 && (
          <ul className="fixes-files" aria-label="Files Resume will discard">
            {s.discard.slice(0, SHOWN_FILES).map((f) => (
              <li key={f}>
                <code>{f}</code>
              </li>
            ))}
            {s.discard.length > SHOWN_FILES && <li>and {s.discard.length - SHOWN_FILES} more</li>}
          </ul>
        )}
        {s.setAside.length > 0 && (
          <ul className="fixes-aside" aria-label="Set aside">
            {s.setAside.map((a, i) => (
              <li key={`${a.group.id}:${i}`}>
                <span className="fixes-aside-title">× {a.group.title}</span>
                <span className="fixes-aside-why">{a.reason}</span>
              </li>
            ))}
          </ul>
        )}
        {refusal && (
          <p className="fixes-box-foot" data-tone="bad" role="alert">
            {refusal}
          </p>
        )}
      </div>
      <div className="fixes-box-actions">
        {key("Close", onClose)}
        {/* While the run's session is live: watch it work in its own folder. */}
        {onOpen &&
          watch &&
          key("Open", () => {
            onOpen(watch.worktree, watch.sessionPath);
            onClose();
          })}
        {s.status === "running" && (
          <>
            {/* Before the branch exists there's no fix to pause after; Stop cancels the start. */}
            {s.branch !== null &&
              key(pausing ? "Pausing…" : "Pause", () => act("pause"), { disabled: pausing })}
            {key("Stop", () => act("stop"))}
          </>
        )}
        {(s.status === "paused" || s.status === "interrupted") && (
          <>
            {key("Stop", () => act("stop"))}
            {key("Resume", () => act("resume"), { primary: true })}
          </>
        )}
        {s.status === "gate" && (
          <>
            {key("Stop here", () => act("stop"))}
            {key("Continue to restructuring", () => act("resume", { confirmRestructure: true }), {
              primary: true,
            })}
          </>
        )}
        {finished && key("Dismiss", () => act("stop"), { primary: true })}
      </div>
    </Modal>
  );
}
