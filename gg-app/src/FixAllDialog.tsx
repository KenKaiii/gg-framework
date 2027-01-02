import { useEffect, useRef, useState } from "react";
import type { FixAllPreview, FixAllState } from "./agent";
import { Modal } from "./Modal";
import { exitModal } from "./modal-exit";
import { StatusGlyph } from "./StatusGlyph";
import { useBoxClock } from "./fix-all-clock";
import {
  PHASES,
  PHASE_NAMES,
  fixAllBoxNote,
  fixAllTally,
  splitFixAllReason,
  type TallyLine,
} from "./fix-all";
import type { FixAll } from "./useFixAll";

/**
 * Fix all's confirm dialog: what a run would do, in order, on which branch, and the rules it
 * keeps. After Start it waits for the run's folder to be set up and the project's own checks to
 * pass there on the untouched code, so a start that fails them is refused here too.
 */
export function FixAllDialog({
  fixAll,
  onClose,
}: {
  fixAll: FixAll;
  onClose: () => void;
}): React.ReactElement {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [starting, setStarting] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const { state, reload } = fixAll;
  useEffect(() => reload(), [reload]);
  /** The state when Start was pressed: a finished earlier run says nothing about this one. */
  const before = useRef<FixAllState | null>(null);

  // Started: close once the branch exists; a failed baseline check is a refusal.
  useEffect(() => {
    if (!starting || !state || state === before.current) return;
    if (state.status === "stopped" && state.branch === null) {
      setStarting(false);
      setRefusal(state.reason ?? "Fix all didn't start.");
    } else if (
      state.branch !== null &&
      (state.status === "running" || state.status === "paused" || state.status === "gate")
    ) {
      exitModal(dialogRef.current, onClose);
    }
  }, [starting, state, onClose]);

  // A started run's state carries no preview; the one shown at Start stays up meanwhile.
  const [kept, setKept] = useState<FixAllPreview | null>(null);
  const live = state?.preview ?? null;
  useEffect(() => {
    if (live) setKept(live);
  }, [live]);
  const preview = live ?? kept;
  const [startedAt, setStartedAt] = useState(() => new Date().toISOString());
  /** The state at Start, for drawing (the ref serves the effect above). */
  const [startedFrom, setStartedFrom] = useState<FixAllState | null>(null);
  const clock = useBoxClock(starting || !preview);
  // After Start: the run's own word on what it's doing (a check command, the commit), timed.
  const run =
    starting && state && state !== startedFrom && state.status === "running" ? state : null;
  const activity = run?.activity ?? { label: "running your checks", since: startedAt };
  const start = (): void => {
    setRefusal(null);
    before.current = state;
    setStartedFrom(state);
    setStartedAt(new Date().toISOString());
    setStarting(true);
    void fixAll.start().then((reason) => {
      if (reason) {
        setStarting(false);
        setRefusal(reason);
      }
    });
  };

  // Cancel after Start stops the start too: nothing has changed until the branch exists.
  // Closing after a refused start clears it too, so nothing of it lingers.
  const hide = (): void => exitModal(dialogRef.current, onClose);
  const cancel = (): void => {
    if (dialogRef.current?.inert) return;
    const failedStart = state?.status === "stopped" && state.branch === null;
    if (starting || (refusal !== null && failedStart)) void fixAll.control("stop");
    hide();
  };
  // Clicking away or Escape after Start only hides the dialog: the start goes on, and the
  // activity bar's Fixes key brings its progress back.
  const dismiss = (): void => (starting ? hide() : cancel());

  return (
    <Modal
      title="Fix all"
      onClose={dismiss}
      dialogRef={dialogRef}
      animateDismiss={false}
      className="fixes-modal fixes-confirm"
    >
      <div className="fixes-modal-body">
        {preview ? (
          <>
            <FixAllBox
              lines={fixAllTally(
                preview,
                starting ? { label: activity.label, elapsed: clock.elapsed(activity.since) } : null,
              )}
            />
            <table className="sr-only">
              <caption>Fixes, in the order they run</caption>
              <tbody>
                {PHASES.map((p) => (
                  <tr key={p}>
                    <th scope="row">{PHASE_NAMES[p]}</th>
                    <td>{preview.phases[p]}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">To fix</th>
                  <td>{preview.fixable}</td>
                </tr>
                <tr>
                  <th scope="row">Needs you</th>
                  <td>{preview.needsYou.length}</td>
                </tr>
                <tr>
                  <th scope="row">Branch</th>
                  <td>{preview.branch}</td>
                </tr>
              </tfoot>
            </table>
            <p className="fixes-box-foot">
              Runs on a new branch in its own folder; this folder and branch stay as they are, so
              you can keep working. The first checks there install from scratch, and build when the
              checks need it. {preview.unchecked ? `${preview.unchecked} ` : ""}
              Asks before restructuring. Nothing is pushed.
            </p>
          </>
        ) : (
          <>
            <FixAllBox
              lines={
                fixAll.error ? fixAllBoxNote(fixAll.error) : fixAllBoxNote("reading the map", true)
              }
            />
            <p className="sr-only" role="status">
              {fixAll.error ?? "Reading the map…"}
            </p>
          </>
        )}
        {starting && (
          <p className="sr-only" role="status">
            {run?.activity ? `${run.activity.label}…` : "Running your checks…"}
          </p>
        )}
        {refusal && <FixAllReason reason={refusal} tone="bad" alert />}
      </div>
      <div className="fixes-box-actions">
        <button type="button" className="key" onClick={cancel}>
          Cancel
        </button>
        {starting ? (
          <button
            type="button"
            className="key primary"
            title="Keep going in the background. The Fixes key under the chat brings it back."
            onClick={hide}
          >
            Hide
          </button>
        ) : (
          <button
            type="button"
            className="key primary"
            disabled={!preview || preview.fixable === 0}
            onClick={start}
          >
            Start
          </button>
        )}
      </div>
    </Modal>
  );
}

/** Why a run stopped or didn't start: one sentence, with any failing check's output folded away. */
export function FixAllReason({
  reason,
  tone,
  alert = false,
}: {
  reason: string;
  tone?: "bad" | "ask";
  alert?: boolean;
}): React.ReactElement {
  const { text, output } = splitFixAllReason(reason);
  return (
    <>
      <p className="fixes-box-foot" data-tone={tone} role={alert ? "alert" : undefined}>
        {text.split(/`([^`]+)`/).map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}
      </p>
      {output && (
        <details className="fixes-output">
          <summary>Show output</summary>
          <pre>{output}</pre>
        </details>
      )}
    </>
  );
}

/** One drawn line of a box, a cell run per segment. */
export function FixAllBoxLine({ line }: { line: TallyLine }): React.ReactElement {
  return (
    <span className="fixes-box-line">
      {line.map((seg, j) =>
        seg.status ? (
          <span key={j} className="fm-g">
            <StatusGlyph status={seg.status} size={12} />
          </span>
        ) : (
          <span key={j} data-ink={seg.ink}>
            {seg.text}
          </span>
        ),
      )}
    </span>
  );
}

/** A drawn box; its words reach screen readers another way. */
export function FixAllBox({ lines }: { lines: readonly TallyLine[] }): React.ReactElement {
  return (
    <pre className="fixes-box" aria-hidden="true">
      {lines.map((line, i) => (
        <FixAllBoxLine key={i} line={line} />
      ))}
    </pre>
  );
}

/** The Map head's Fix all key; during a run it shows progress instead. */
export function FixAllKey({
  fixAll,
  ready,
  running,
  onOpen,
}: {
  fixAll: FixAll;
  /** The map is built and showing. */
  ready: boolean;
  /** The window's agent is working. */
  running: boolean;
  onOpen: () => void;
}): React.ReactElement {
  const s: FixAllState | null = fixAll.state;
  const live =
    !!s &&
    (s.status === "running" ||
      s.status === "paused" ||
      s.status === "gate" ||
      s.status === "interrupted");
  const nothing = s?.status === "idle" && (s.preview?.fixable ?? 0) === 0;
  const disabled = !ready || running || live || nothing;
  const title = live
    ? "Fix all is running. Its progress is in the activity bar."
    : !ready
      ? "Build the map first."
      : running
        ? "GG is busy. Fix all when it's done."
        : nothing
          ? "Nothing on the map can be fixed unattended."
          : "Fix every finding the map can, one checked commit at a time";
  return (
    <button type="button" className="key key-sm" disabled={disabled} title={title} onClick={onOpen}>
      {live && s ? `Fixing ${s.done.length + s.setAside.length}/${s.total}` : "Fix all"}
    </button>
  );
}
