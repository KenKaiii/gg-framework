import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  getGitShipState,
  setShipProofPublish,
  shipGitChanges,
  writeGitCommitMessage,
  type GitShipActionKind,
  type GitShipResult,
  type GitShipStatus,
} from "./agent";
import { FloatingSurface } from "./FloatingSurface";
import { Modal } from "./Modal";
import { Icon } from "./Icon";
import { ModalDismissButton } from "./modal-embed";
import { useAnchoredPopover, useScrollEdges } from "./popover";
import { FormActions, Pill, SetNote, TextArea } from "./settings-ui";
import { toast } from "./toast";
import { pluralize } from "./workspace-title";

const COMMITS: ReadonlySet<GitShipActionKind> = new Set([
  "commit",
  "commit_push",
  "commit_push_pr",
]);
const AGENT_BUSY = "Committing and pushing waits until the agent finishes.";
const PROOF_WORD: Record<string, string> = {
  pass: "passed",
  fail: "failed",
  partial: "partly passed",
};

export interface ShipFailure {
  error: string;
  detail: string;
}

/** Hands a prompt to the agent; false when it couldn't be sent. */
export type AskAgent = (prompt: string, label: string) => boolean;

/** The title-bar key's one word; the modal carries the full action. */
export function shipKeyWord(kind: GitShipActionKind): string {
  if (kind === "push" || kind === "push_pr") return "Push";
  if (kind === "pull") return "Pull";
  return "Commit";
}

function busyWord(kind: GitShipActionKind): string {
  if (COMMITS.has(kind)) return "Committing…";
  return kind === "pull" ? "Pulling…" : "Pushing…";
}

/** One line on what the action will do, in plain words. */
export function shipSummary({ state, action }: GitShipStatus): string {
  const files = pluralize(state.changes, "changed file", "changed files");
  const commits = pluralize(state.ahead, "unpushed commit", "unpushed commits");
  const into = state.defaultBranch ? ` into ${state.defaultBranch}` : "";
  const branch = state.branch ?? "this branch";
  switch (action.kind) {
    case "commit":
      return `Commits ${files} on ${branch}. This project has no remote, so nothing is pushed.`;
    case "commit_push":
      return `Commits ${files} and pushes them to ${branch} on GitHub or your remote.`;
    case "commit_push_pr":
      return `Commits ${files}, pushes ${branch} and opens a pull request${into}.`;
    case "push":
      return `Pushes ${commits} to ${action.target ?? branch}.`;
    case "push_pr":
      return `Pushes ${commits} on ${branch} and opens a pull request${into}.`;
    case "pull":
      return `Pulls ${pluralize(state.behind, "new commit", "new commits")} from ${action.target ?? "the remote"}.`;
    default:
      return action.reason ?? "";
  }
}

/** The menu's heading: what is waiting to go out. */
export function shipHeading({ state, action }: GitShipStatus): string {
  if (COMMITS.has(action.kind)) return pluralize(state.changes, "changed file", "changed files");
  return pluralize(state.ahead, "unpushed commit", "unpushed commits");
}

// A commit keeps running after its menu closes, and the title row remounts
// when a panel opens: the step in flight lives here so the key never offers a
// second commit over the first.
const shipRuns = new Map<string, string>();
const runListeners = new Set<() => void>();

function setShipRun(key: string, step: string | null): void {
  if (step === null) shipRuns.delete(key);
  else shipRuns.set(key, step);
  for (const listener of runListeners) listener();
}

function subscribeRuns(listener: () => void): () => void {
  runListeners.add(listener);
  return () => runListeners.delete(listener);
}

/** What the agent is asked when shipping is blocked or failed. */
export function shipFixPrompt(label: string, problem: string, detail = ""): string {
  const said = detail.trim() ? `\n\nGit said:\n\`\`\`\n${detail.trim()}\n\`\`\`` : "";
  return (
    `The Git panel's "${label}" button couldn't go through.\n\n${problem}${said}\n\n` +
    "Find out why and fix it so it can, then tell me what you changed. Never use --force or " +
    "--no-verify, and ask me before anything that rewrites history or discards work."
  );
}

/** The success toast's words, and where its Open link goes (or null). */
export function shippedToast(
  result: GitShipResult,
  repoUrl: string | null,
): { message: string; url: string | null } {
  if (result.pr) return { message: `Opened PR #${result.pr.number}`, url: result.pr.url };
  const branch = result.branch ?? "the branch";
  if (result.pushed) {
    const url = repoUrl && result.branch ? `${repoUrl}/tree/${encodeURI(result.branch)}` : null;
    return { message: `Pushed to ${branch}`, url };
  }
  if (result.pulled) return { message: `Pulled into ${branch}`, url: null };
  return { message: result.commit ? `Committed ${result.commit}` : "Committed", url: null };
}

interface ModalProps {
  status: GitShipStatus;
  /** A commit, push or pull that failed; without one the action is blocked. */
  failure?: ShipFailure | null;
  onClose: () => void;
  onAskAgent?: AskAgent;
}

/**
 * Why the ship key can't go through: the blocked reason, or git's own error
 * after a failed commit, push or pull, with a way to hand it to the agent.
 */
export function GitShipModal({
  status,
  failure = null,
  onClose,
  onAskAgent,
}: ModalProps): React.ReactElement {
  const { action } = status;
  const problem = failure?.error ?? action.reason ?? "";
  const detail = failure?.detail ?? "";

  function ask(): void {
    if (onAskAgent?.(shipFixPrompt(action.label, problem, detail), `Fix: ${action.label}`)) {
      onClose();
    }
  }

  return (
    <Modal title={action.label} onClose={onClose}>
      <SetNote tone={failure ? "bad" : undefined}>{problem}</SetNote>
      {detail && <pre className="git-ship-detail">{detail}</pre>}
      <FormActions>
        <ModalDismissButton onClick={onClose}>Close</ModalDismissButton>
        {onAskAgent && (
          <Pill primary onClick={ask}>
            Ask GG to fix
          </Pill>
        )}
      </FormActions>
    </Modal>
  );
}

/** Its place in the menu's entrance: rows follow the panel in, one beat apart. */
const beat = (i: number): React.CSSProperties => ({ "--i": i }) as React.CSSProperties;

function ShipRow({
  label,
  note,
  index,
  disabled = false,
  focus = false,
  onClick,
}: {
  label: string;
  note: string;
  index: number;
  disabled?: boolean;
  /** Takes focus when the menu opens, so Enter runs it. */
  focus?: boolean;
  onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      className="ship-row pop-row"
      style={beat(index)}
      disabled={disabled}
      // The keys' ░▒▓ fill on hover and press (dust.ts).
      data-dust=""
      data-pop-focus={focus || undefined}
      onClick={onClick}
    >
      <span className="ship-row-label">{label}</span>
      <span className="ship-row-note">{note}</span>
    </button>
  );
}

interface MenuProps {
  status: GitShipStatus;
  /** The message couldn't be written with AI: ask for one instead of offering blank. */
  unwritten?: boolean;
  /** Opened from the keyboard: focus lands on the first row, lit. A click leaves the rows unlit. */
  keyboard?: boolean;
  id: string;
  ref: React.Ref<HTMLDivElement>;
  style: React.CSSProperties;
  /** Run the action with plain git; a blank message is written from the changes first. */
  onRun: (message: string, newBranch: boolean) => void;
  /** Hand the commit to the agent (checks, review, commit, push). */
  onReview?: () => void;
  /** Shows the changed files; absent where they're already on show (the Git tab). */
  onShowChanges?: () => void;
}

/**
 * The ship key's menu: a row per way out. The agent checks and reviews first,
 * or plain git goes now, with a message the user types or leaves blank for GG
 * to write. Nothing is written while it is open; a press closes it and the key
 * carries the progress.
 */
export function ShipMenu({
  status,
  unwritten = false,
  keyboard = false,
  id,
  ref,
  style,
  onRun,
  onReview,
  onShowChanges,
}: MenuProps): React.ReactElement {
  const { action, state } = status;
  const commits = COMMITS.has(action.kind);
  const canReview = commits && onReview !== undefined;
  const [message, setMessage] = useState("");
  const titleId = useId();
  const noteId = useId();
  const rowsRef = useRef<HTMLDivElement>(null);
  const onScroll = useScrollEdges(rowsRef, true);
  const ready = !commits || !unwritten || message.trim().length > 0;
  const proof = status.proof?.latest ? status.proof : null;
  const opensPr = action.kind === "commit_push_pr" || action.kind === "push_pr" || action.canBranch;
  const [publishProof, setPublishProof] = useState(status.proof?.publish ?? false);
  const toggleProof = (next: boolean): void => {
    setPublishProof(next);
    void setShipProofPublish(next).catch((e: unknown) => {
      setPublishProof(!next);
      toast(`Couldn't change it: ${String(e)}`, "error");
    });
  };
  // Enter goes to the review when there is one; otherwise straight to typing.
  const typing = commits && (unwritten || !canReview);

  // Arrow keys walk the rows; inside the message they stay the caret's. Opened
  // by a click, focus rests on the list itself: Enter still runs the first row.
  function walkRows(event: React.KeyboardEvent<HTMLDivElement>): void {
    const rows = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(".ship-row:not(:disabled)"),
    );
    const down = event.key === "ArrowDown";
    if (event.target === rowsRef.current) {
      if (event.key === "Enter") rows[0]?.click();
      else if (down || event.key === "ArrowUp") rows[down ? 0 : rows.length - 1]?.focus();
      else return;
      event.preventDefault();
      return;
    }
    if (!down && event.key !== "ArrowUp") return;
    if (!(event.target instanceof HTMLButtonElement)) return;
    const at = rows.indexOf(event.target);
    if (at < 0) return;
    event.preventDefault();
    rows[(at + (down ? 1 : -1) + rows.length) % rows.length]?.focus();
  }

  return (
    <div
      ref={ref}
      id={id}
      // `studio` puts the rows in reach of the dust fill, which the shell scopes.
      className="studio pop-panel ship-menu"
      data-side="below"
      role="dialog"
      aria-labelledby={titleId}
      style={style}
      onKeyDown={walkRows}
    >
      <header className="pop-head">
        <h2 id={titleId} className="pop-title">
          {shipHeading(status)}
        </h2>
        {commits && state.changes > 0 && onShowChanges && (
          <button type="button" className="ilink pop-count" onClick={onShowChanges}>
            View changes
          </button>
        )}
      </header>
      <div
        ref={rowsRef}
        className="pop-scroll pop-body ship-rows"
        tabIndex={-1}
        data-pop-focus={!typing && !keyboard ? true : undefined}
        onScroll={onScroll}
      >
        {canReview && (
          <>
            <ShipRow
              label="Review & commit"
              note={`GG checks and reviews it, then ${state.hasRemote ? "pushes" : "commits"}`}
              index={0}
              focus={!typing && keyboard}
              onClick={onReview}
            />
            <div className="ship-divider pop-row" style={beat(1)} role="separator" />
          </>
        )}
        {commits && (
          <TextArea
            className="ship-msg pop-row"
            style={beat(1)}
            value={message}
            rows={2}
            aria-label="Commit message"
            aria-describedby={unwritten ? noteId : undefined}
            placeholder={
              unwritten ? "What changed, and why" : "Message, or leave blank and GG writes it"
            }
            data-pop-focus={typing || undefined}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || !ready) return;
              e.preventDefault();
              onRun(message, false);
            }}
          />
        )}
        {unwritten && (
          <p id={noteId} className="ship-note" role="alert">
            Couldn&apos;t write one with AI. Type one to commit.
          </p>
        )}
        <ShipRow
          label={action.label}
          note={commits ? "Straight away, with no review" : shipSummary(status).replace(/\.$/, "")}
          index={2}
          disabled={!ready}
          focus={!commits && keyboard}
          onClick={() => onRun(message, false)}
        />
        {action.canBranch && (
          <ShipRow
            label="Open a PR instead"
            note={`From a new branch, leaving ${state.branch ?? "this branch"} as it is`}
            index={3}
            disabled={!ready}
            onClick={() => onRun(message, true)}
          />
        )}
        {proof && opensPr && (
          <label className="ship-proof pop-row" style={beat(4)}>
            <input
              type="checkbox"
              checked={publishProof}
              onChange={(e) => toggleProof(e.target.checked)}
            />
            <span className="ship-proof-text">
              <span className="ship-row-label">Add the Proof to the pull request</span>
              <span className="ship-row-note">
                {`"${proof.latest!.title}", ${PROOF_WORD[proof.latest!.stage] ?? proof.latest!.stage}. Its screenshots go to the gg-proof branch.`}
              </span>
            </span>
          </label>
        )}
      </div>
    </div>
  );
}

// Each project's last ship status, shared by every ship key: a switch back to a
// project shows its key at once, and a read started as a switch lands is reused.
const shipStatus = new Map<string, { value: GitShipStatus; refreshKey?: string }>();
const statusListeners = new Set<() => void>();
const statusReads = new Map<string, { seq: number; done: Promise<void> }>();
let statusSeq = 0;

function subscribeStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

/**
 * Re-read the ship status of `project`, the project this window's session is
 * on now. `join` reuses a read already under way for it instead of starting
 * another; the newest read's answer always wins.
 */
export function refreshShipStatus(
  project: string,
  { join = false, refreshKey }: { join?: boolean; refreshKey?: string } = {},
): Promise<void> {
  const pending = statusReads.get(project);
  if (join && pending) return pending.done;
  const seq = ++statusSeq;
  const latest = (): boolean => statusReads.get(project)?.seq === seq;
  const done = getGitShipState()
    .then((next) => {
      if (latest()) shipStatus.set(project, { value: next, refreshKey });
    })
    .catch(() => {
      if (latest()) shipStatus.delete(project);
    })
    .finally(() => {
      if (!latest()) return;
      statusReads.delete(project);
      for (const listener of statusListeners) listener();
    });
  statusReads.set(project, { seq, done });
  return done;
}

function useShipStatus(project: string | null) {
  return useSyncExternalStore(subscribeStatus, () =>
    project ? (shipStatus.get(project) ?? null) : null,
  );
}

export function useMergedBranch(project: string | null, branch: string | null | undefined) {
  const status = useShipStatus(project)?.value;
  const state = status?.state;
  if (
    !branch ||
    status?.locked ||
    state?.branch !== branch ||
    !state.mergedPr ||
    state.pr ||
    !state.defaultBranch ||
    state.defaultBranch === branch
  )
    return null;
  return { number: state.mergedPr, target: state.defaultBranch };
}

interface ButtonProps {
  /** The agent or its subagents are working: shipping waits. */
  running: boolean;
  /** Changes when the repo may have moved (dirty count, branch); refetches. */
  refreshKey: string;
  /** The project: a remount (the title row moving when a panel opens) shows its last status at once. */
  project?: string | null;
  /** The session is on `project` now, so its status can be read; false while a switch to it lands. */
  live?: boolean;
  onShipped: (result: GitShipResult) => void;
  /** Hand the commit to the agent (`/commit`); absent when the project has no such command. */
  onReview?: () => boolean;
  onAskAgent?: AskAgent;
  onShowChanges?: () => void;
  /**
   * The title row's key: a click opens the side panel's Git tab instead of the
   * menu (the tab's own ship key runs it). `open` says whether that tab shows.
   */
  onOpen?: () => void;
  open?: boolean;
  // Local changes are known before the GitHub action is ready.
  changeCount?: number;
  pending?: boolean;
  /** The Git tab's main action: full width, in a strip of its own. */
  wide?: boolean;
}

/**
 * The title bar's one ship key. Its label follows the repo (Commit & push,
 * Push, Pull); a pull runs at once, everything else opens a menu under the key,
 * then runs here with the menu closed and the key naming the step in flight.
 */
export function ShipButton({
  running,
  refreshKey,
  project = null,
  live = true,
  onShipped,
  onReview,
  onAskAgent,
  onShowChanges,
  onOpen,
  open = false,
  changeCount,
  pending = false,
  wide = false,
}: ButtonProps): React.ReactElement | null {
  // Never another project's status: a project's own last one, or nothing yet.
  const known = useShipStatus(project);
  const [unkeyed, setUnkeyed] = useState<GitShipStatus | null>(null);
  // A changed local count wins over an older snapshot while GitHub is still answering.
  const stale =
    onOpen &&
    changeCount !== undefined &&
    known?.refreshKey !== refreshKey &&
    known?.value.state.changes !== changeCount;
  const status = project ? (stale ? null : (known?.value ?? null)) : unkeyed;
  const [menu, setMenu] = useState<{ unwritten: boolean; keyboard: boolean } | null>(null);
  const [problem, setProblem] = useState<{ failure: ShipFailure | null } | null>(null);
  const [pulling, setPulling] = useState(false);
  const { anchorRef, popoverRef, style } = useAnchoredPopover<HTMLButtonElement, HTMLDivElement>(
    menu !== null,
    () => setMenu(null),
    "below",
  );
  const menuId = useId();
  const [version, setVersion] = useState(0);
  const runKey = project ?? "";
  const step = useSyncExternalStore(subscribeRuns, () => shipRuns.get(runKey) ?? null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The repo can move outside GG (a push from a terminal): re-read on focus.
  useEffect(() => {
    const refresh = (): void => setVersion((v) => v + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  // What this key last read for: arriving at a project joins the read its
  // switch started; a change while it shows the project reads again.
  const readFor = useRef<string | null>(null);
  useEffect(() => {
    if (!live) {
      readFor.current = null;
      return;
    }
    if (project) {
      const join = readFor.current !== project;
      readFor.current = project;
      void refreshShipStatus(project, { join, refreshKey });
      return;
    }
    let cancelled = false;
    getGitShipState()
      .then((next) => {
        if (!cancelled) setUnkeyed(next);
      })
      .catch(() => {
        if (!cancelled) setUnkeyed(null);
      });
    return () => {
      cancelled = true;
    };
  }, [running, refreshKey, version, project, live]);

  if (!status && !onOpen && !changeCount) return null;
  const kind = status?.action.kind ?? (changeCount ? "commit" : "none");
  const locked = running ? AGENT_BUSY : status?.locked;

  const shipped = (result: GitShipResult): void => {
    setProblem(null);
    setVersion((v) => v + 1);
    onShipped(result);
  };

  // The menu is closed by now: a failure opens a dialog, or toasts when this key
  // was remounted meanwhile and can no longer show one.
  const failed = (failure: ShipFailure): void => {
    if (mounted.current) setProblem({ failure });
    else toast(failure.error, "error");
  };

  async function run(message: string, newBranch: boolean): Promise<void> {
    setMenu(null);
    let text = message.trim();
    try {
      if (COMMITS.has(kind) && !text) {
        setShipRun(runKey, "Writing…");
        const written = await writeGitCommitMessage().catch(() => null);
        if (!written?.generated) {
          if (mounted.current) setMenu({ unwritten: true, keyboard: false });
          else toast("Couldn't write a commit message. Nothing was committed.", "error");
          return;
        }
        text = written.body ? `${written.subject}\n\n${written.body}` : written.subject;
      }
      setShipRun(runKey, busyWord(kind));
      const response = await shipGitChanges(kind, text, newBranch);
      if (response.ok) shipped(response.result);
      else failed({ error: response.error, detail: response.detail });
    } catch (error) {
      failed({ error: error instanceof Error ? error.message : String(error), detail: "" });
    } finally {
      setShipRun(runKey, null);
      if (mounted.current) setVersion((v) => v + 1);
    }
  }

  async function pull(): Promise<void> {
    setPulling(true);
    try {
      const response = await shipGitChanges("pull", "");
      if (response.ok) shipped(response.result);
      else setProblem({ failure: { error: response.error, detail: response.detail } });
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), "error");
      setVersion((v) => v + 1);
    } finally {
      setPulling(false);
    }
  }

  if (kind === "none" && !step) {
    if (onOpen) {
      return (
        <button
          type="button"
          className="key key-sm git-open"
          id={pending ? undefined : "changes-key"}
          aria-busy={pending || undefined}
          aria-label={pending ? "Checking Git" : "Changes"}
          title={pending ? "Checking Git" : "Changes"}
          disabled={pending}
          onClick={onOpen}
        >
          <Icon name="term" size={16} />
          <span className="head-long">{pending ? "Git" : "Changes"}</span>
        </button>
      );
    }
    if (wide) return null;
    return (
      <span className="clean-mark" title={status?.action.reason ?? undefined}>
        <Icon name="check" />
        <span>Clean</span>
      </span>
    );
  }

  const blocked = kind === "blocked";
  const files = COMMITS.has(kind) ? (status?.state.changes ?? changeCount ?? 0) : 0;
  const busy = pulling ? "Pulling…" : step;
  const opener = onOpen !== undefined;
  const label = busy ?? (blocked ? status?.action.label : shipKeyWord(kind));
  const direction =
    kind === "pull" ? "down" : kind === "push" || kind === "push_pr" ? "send" : null;
  const key = (
    <button
      ref={anchorRef}
      type="button"
      id={opener ? "changes-key" : undefined}
      className={`key${wide ? "" : " key-sm"} git-ship${blocked ? "" : " primary"}`}
      aria-label={files > 0 && !busy ? `${label} ${pluralize(files, "file", "files")}` : undefined}
      aria-busy={busy !== null || (!opener && !status)}
      aria-haspopup={opener || kind === "pull" ? undefined : "dialog"}
      aria-expanded={opener ? open : menu !== null || undefined}
      aria-controls={opener ? (open ? "git-pane" : undefined) : menu ? menuId : undefined}
      // Opening the Git tab never waits on the agent; running it does.
      disabled={!opener && (!status || locked !== null || busy !== null)}
      title={
        opener
          ? open
            ? "Hide Git"
            : "Show Git: commit, branches, pull requests"
          : busy || menu
            ? undefined
            : (locked ?? status?.action.reason ?? status?.action.label)
      }
      onClick={(event) => {
        // A click from the keyboard carries no click count.
        const keyboard = event.detail === 0;
        if (opener) onOpen();
        else if (kind === "pull") void pull();
        else if (blocked) setProblem({ failure: null });
        else setMenu((current) => (current ? null : { unwritten: false, keyboard }));
      }}
    >
      {direction && !busy && <Icon name={direction} className="head-long" />}
      <span className="lb">{label}</span>
      {files > 0 && !busy && <span className="well">{files}</span>}
    </button>
  );
  if (opener || !status) return key;
  return (
    <>
      {wide ? <div className="sp-action">{key}</div> : key}
      <span className="sr-only" role="status">
        {step === "Writing…" ? "Writing a commit message from your changes." : (busy ?? "")}
      </span>
      {createPortal(
        <FloatingSurface>
          {menu && !blocked && (
            <ShipMenu
              ref={popoverRef}
              id={menuId}
              style={style}
              status={status}
              unwritten={menu.unwritten}
              keyboard={menu.keyboard}
              onRun={(message, newBranch) => void run(message, newBranch)}
              onReview={
                onReview &&
                (() => {
                  if (onReview()) setMenu(null);
                })
              }
              onShowChanges={
                onShowChanges &&
                (() => {
                  setMenu(null);
                  onShowChanges();
                })
              }
            />
          )}
        </FloatingSurface>,
        document.body,
      )}
      {problem && (
        <GitShipModal
          status={status}
          failure={problem.failure}
          onClose={() => {
            setProblem(null);
            setVersion((v) => v + 1);
          }}
          onAskAgent={onAskAgent}
        />
      )}
    </>
  );
}
