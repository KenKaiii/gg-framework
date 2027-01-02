import { useEffect, useRef, useState } from "react";
import "./FeatureMap.css";
import type { FixAllControlAction, FixAllState } from "./agent";
import { FixAllBox, FixAllBoxLine, FixAllReason } from "./FixAllDialog";
import { Modal } from "./Modal";
import { modalDismissHandler } from "./modal-exit";
import {
  LOOK_SHOWN,
  PAUSING,
  PHASE_NAMES,
  fixAllProgress,
  fixAllSummary,
  type FixAllLook,
  type TallyLine,
} from "./fix-all";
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

/** A row's cells inside the box's two rules, so its wash and focus never cross them. */
function LookCells({ lines }: { lines: readonly TallyLine[] }): React.ReactElement {
  const edge = lines.map(() => "│").join("\n");
  return (
    <span className="fixes-look-cells" aria-hidden="true">
      <span data-ink="rule">{edge}</span>
      <span className="fixes-look-in">
        {lines.map((line, i) => (
          <FixAllBoxLine key={i} line={line.slice(1, -1)} />
        ))}
      </span>
      <span data-ink="rule">{edge}</span>
    </span>
  );
}

/** What needs a look, in the box: a button per fix that unfolds its full reason. */
function LookSection({
  look,
  onToggle,
  onShowAll,
}: {
  look: FixAllLook;
  onToggle: (key: string) => void;
  onShowAll: () => void;
}): React.ReactElement {
  const list = useRef<HTMLUListElement>(null);
  const revealed = useRef(false);
  // "Show all" goes away once pressed: focus moves to the first row it revealed.
  useEffect(() => {
    if (!revealed.current || look.more) return;
    revealed.current = false;
    list.current?.querySelectorAll("button")[LOOK_SHOWN]?.focus();
  }, [look.more]);
  return (
    <div className="fixes-box fixes-look">
      <div aria-hidden="true">
        {look.head.map((line, i) => (
          <FixAllBoxLine key={i} line={line} />
        ))}
      </div>
      <ul ref={list} className="fixes-look-rows" aria-label="Needs a look">
        {look.rows.map((r) => (
          <li key={r.key}>
            <button
              type="button"
              className="fixes-look-row"
              data-mark={r.mark === "✓" ? "kept" : "aside"}
              aria-expanded={r.open}
              onClick={() => onToggle(r.key)}
            >
              <span className="sr-only">
                {r.mark === "✓" ? "Fixed, still flagged" : "Set aside"}: {r.title}. {r.reason}
              </span>
              <LookCells lines={r.lines} />
            </button>
          </li>
        ))}
      </ul>
      {/* Outside the scrolling rows, so an open row never pushes it out of view. */}
      {look.more && (
        <button
          type="button"
          className="fixes-look-row"
          onClick={() => {
            revealed.current = true;
            onShowAll();
          }}
        >
          <span className="sr-only">Show all {look.more.count}</span>
          <LookCells lines={look.more.lines} />
        </button>
      )}
    </div>
  );
}

/** Fix all's progress and controls, in the confirm's box: counts, the fix in hand, what needs a look. */
export function FixesPanel({ state, onControl, onClose, onOpen }: Props): React.ReactElement {
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [all, setAll] = useState(false);
  const s = state;
  const finished = s.status === "done" || s.status === "stopped";
  const pausing = s.status === "running" && s.reason === PAUSING;
  const clock = useBoxClock(s.status === "running");
  const box = fixAllProgress(s, clock, { open, all });
  const toggle = (key: string) =>
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(key)) next.add(key);
      return next;
    });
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
    onClick: React.MouseEventHandler<HTMLButtonElement>,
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
        <FixAllBox lines={box.head} />
        {box.look && (
          <LookSection look={box.look} onToggle={toggle} onShowAll={() => setAll(true)} />
        )}
        <FixAllBox lines={box.foot} />
        <p className="sr-only" role="status">
          {headline(s)}
        </p>
        {s.reason && !pausing && (
          <FixAllReason reason={s.reason} tone={s.status === "stopped" ? "ask" : undefined} />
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
        {refusal && <FixAllReason reason={refusal} tone="bad" alert />}
      </div>
      <div className="fixes-box-actions">
        {key("Close", modalDismissHandler(onClose))}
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
