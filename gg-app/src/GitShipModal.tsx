import { useEffect, useId, useRef, useState } from "react";
import {
  getGitShipState,
  shipGitChanges,
  writeGitCommitMessage,
  type GitShipActionKind,
  type GitShipResult,
  type GitShipStatus,
} from "./agent";
import { Modal } from "./Modal";
import { PixelCheck } from "./PixelCheck";
import { ShimmerText } from "./ShimmerText";
import { ModalDismissButton } from "./modal-embed";
import { FormActions, FormField, Pill, SetNote, TextArea } from "./settings-ui";
import { toast } from "./toast";
import { pluralize } from "./workspace-title";

const COMMITS: ReadonlySet<GitShipActionKind> = new Set([
  "commit",
  "commit_push",
  "commit_push_pr",
]);
const PRS: ReadonlySet<GitShipActionKind> = new Set(["commit_push_pr", "push_pr"]);
const AGENT_BUSY = "Committing and pushing waits until the agent finishes.";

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
  /** Opens with this error showing (a pull that failed without a modal). */
  initialFailure?: ShipFailure | null;
  onClose: () => void;
  onShipped: (result: GitShipResult) => void;
  onAskAgent?: AskAgent;
  onShowChanges: () => void;
}

/**
 * Confirm before the ship button commits, pushes or opens a PR: where it
 * goes, an AI-written commit message the user can edit (even while it is
 * being written), and the file count. Git's own error shows here on failure,
 * with a way to hand it to the agent.
 */
export function GitShipModal({
  status,
  initialFailure = null,
  onClose,
  onShipped,
  onAskAgent,
  onShowChanges,
}: ModalProps): React.ReactElement {
  const { action, state } = status;
  const commits = COMMITS.has(action.kind);
  const [message, setMessage] = useState("");
  const [writing, setWriting] = useState(commits && !initialFailure);
  const [fallback, setFallback] = useState(false);
  const touched = useRef(false);
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<ShipFailure | null>(initialFailure);
  const messageId = useId();
  const hintId = useId();

  useEffect(() => {
    if (!commits || initialFailure) return;
    let cancelled = false;
    writeGitCommitMessage()
      .then((written) => {
        if (cancelled) return;
        // Never replace what the user already typed.
        if (!touched.current) {
          setMessage(written.body ? `${written.subject}\n\n${written.body}` : written.subject);
        }
        setFallback(!written.generated);
      })
      .catch(() => {
        if (!cancelled) setFallback(true);
      })
      .finally(() => {
        if (!cancelled) setWriting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [commits, initialFailure]);

  async function run(newBranch: boolean): Promise<void> {
    setRunning(true);
    try {
      const response = await shipGitChanges(action.kind, message.trim(), newBranch);
      if (response.ok) {
        onShipped(response.result);
        return;
      }
      setFailure({ error: response.error, detail: response.detail });
    } catch (error) {
      setFailure({ error: error instanceof Error ? error.message : String(error), detail: "" });
    }
    setRunning(false);
  }

  function ask(problem: string, detail: string): void {
    if (onAskAgent?.(shipFixPrompt(action.label, problem, detail), `Fix: ${action.label}`)) {
      onClose();
    }
  }

  const close = (): void => {
    if (!running) onClose();
  };

  if (action.kind === "blocked" || failure) {
    const problem = failure?.error ?? action.reason ?? "";
    const detail = failure?.detail ?? "";
    return (
      <Modal title={action.label} onClose={close}>
        <SetNote tone={failure ? "bad" : undefined}>{problem}</SetNote>
        {detail && <pre className="git-ship-detail">{detail}</pre>}
        <FormActions>
          <ModalDismissButton onClick={close}>Close</ModalDismissButton>
          {onAskAgent && (
            <Pill primary onClick={() => ask(problem, detail)}>
              Ask GG to fix
            </Pill>
          )}
        </FormActions>
      </Modal>
    );
  }

  const ready = !running && (!commits || message.trim().length > 0);
  const hint = fallback
    ? "Couldn't write one with AI. Edit it before committing."
    : PRS.has(action.kind)
      ? "The first line is the commit subject and the pull request title."
      : "The first line is the commit subject.";

  return (
    <Modal title={action.label} onClose={close}>
      <SetNote>
        {shipSummary(status)}
        {commits && state.changes > 0 && (
          <>
            {" "}
            <button type="button" className="ilink" onClick={onShowChanges}>
              Review the changes
            </button>
          </>
        )}
      </SetNote>
      {commits && (
        <FormField label="Commit message" htmlFor={messageId} hint={hint} hintId={hintId}>
          <div className="git-ship-msg">
            <TextArea
              id={messageId}
              value={message}
              rows={6}
              disabled={running}
              aria-busy={writing}
              aria-describedby={hintId}
              placeholder={writing ? "" : "What changed, and why"}
              onChange={(e) => {
                touched.current = true;
                setMessage(e.target.value);
              }}
            />
            {/* Sits in the empty field; typing over it still works and hides it. */}
            {writing && !message && (
              <span className="git-ship-writing" aria-hidden="true">
                <ShimmerText base="var(--text-dim)" bright="var(--text)">
                  GG is reading your changes and writing a commit message…
                </ShimmerText>
              </span>
            )}
          </div>
          <span className="sr-only" role="status">
            {writing ? "Writing a commit message from your changes." : ""}
          </span>
        </FormField>
      )}
      <FormActions>
        <ModalDismissButton onClick={close} disabled={running}>
          Cancel
        </ModalDismissButton>
        {action.canBranch && (
          <Pill
            disabled={!ready}
            title={`Commit on a new branch and open a pull request instead of pushing to ${state.branch ?? "this branch"}`}
            onClick={() => void run(true)}
          >
            Open a PR instead
          </Pill>
        )}
        <Pill primary disabled={!ready} onClick={() => void run(false)}>
          {running ? busyWord(action.kind) : action.label}
        </Pill>
      </FormActions>
    </Modal>
  );
}

const lastShipStatus = new Map<string, GitShipStatus>();

interface ButtonProps {
  /** The agent or its subagents are working: shipping waits. */
  running: boolean;
  /** Changes when the repo may have moved (dirty count, branch); refetches. */
  refreshKey: string;
  /** The project: a remount (the title row moving when a panel opens) shows its last status at once. */
  project?: string | null;
  onShipped: (result: GitShipResult) => void;
  onAskAgent?: AskAgent;
  onShowChanges: () => void;
}

/**
 * The title bar's one ship key. Its label follows the repo (Commit & push,
 * Push, Pull); a pull runs at once, everything else confirms first.
 */
export function ShipButton({
  running,
  refreshKey,
  project = null,
  onShipped,
  onAskAgent,
  onShowChanges,
}: ButtonProps): React.ReactElement | null {
  const [status, setStatus] = useState<GitShipStatus | null>(() =>
    project ? (lastShipStatus.get(project) ?? null) : null,
  );
  const [open, setOpen] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [pullFailure, setPullFailure] = useState<ShipFailure | null>(null);
  const [version, setVersion] = useState(0);

  // The repo can move outside GG (a push from a terminal): re-read on focus.
  useEffect(() => {
    const refresh = (): void => setVersion((v) => v + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  useEffect(() => {
    let cancelled = false;
    getGitShipState()
      .then((next) => {
        if (project) lastShipStatus.set(project, next);
        if (!cancelled) setStatus(next);
      })
      .catch(() => {
        if (project) lastShipStatus.delete(project);
        if (!cancelled) setStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [running, refreshKey, version, project]);

  if (!status) return null;
  const { action } = status;
  const locked = running ? AGENT_BUSY : status.locked;

  const shipped = (result: GitShipResult): void => {
    setOpen(false);
    setPullFailure(null);
    setVersion((v) => v + 1);
    onShipped(result);
  };

  async function pull(): Promise<void> {
    setPulling(true);
    try {
      const response = await shipGitChanges("pull", "");
      if (response.ok) shipped(response.result);
      else {
        setPullFailure({ error: response.error, detail: response.detail });
        setOpen(true);
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), "error");
      setVersion((v) => v + 1);
    } finally {
      setPulling(false);
    }
  }

  if (action.kind === "none") {
    return (
      <span className="clean-mark" title={action.reason ?? undefined}>
        <PixelCheck />
        <span>Clean</span>
      </span>
    );
  }

  const blocked = action.kind === "blocked";
  const files = COMMITS.has(action.kind) ? status.state.changes : 0;
  const label = pulling ? "Pulling…" : shipKeyWord(action.kind);
  return (
    <>
      <button
        type="button"
        className={`key key-sm git-ship${blocked ? "" : " primary"}`}
        // Blocked stays focusable: clicking it explains why and offers a fix.
        aria-disabled={blocked || undefined}
        aria-label={files > 0 ? `${label} ${pluralize(files, "file", "files")}` : undefined}
        disabled={locked !== null || pulling}
        title={locked ?? action.reason ?? action.label}
        onClick={() => (action.kind === "pull" ? void pull() : setOpen(true))}
      >
        <span className="lb">{label}</span>
        {files > 0 && <span className="well">{files}</span>}
      </button>
      {open && (
        <GitShipModal
          status={status}
          initialFailure={pullFailure}
          onClose={() => {
            setOpen(false);
            setPullFailure(null);
            setVersion((v) => v + 1);
          }}
          onShipped={shipped}
          onAskAgent={onAskAgent}
          onShowChanges={() => {
            setOpen(false);
            onShowChanges();
          }}
        />
      )}
    </>
  );
}
