import { useEffect, useState } from "react";
import { theme } from "./theme";
import { ProjectWorktrees } from "./ProjectWorktrees";
import {
  listSessionPage,
  selectProject,
  isSupersededSelection,
  importTranscript,
  focusWindowByOffset,
  arrangeAllWindows,
  type RecentSession,
} from "./agent";
import { Badge } from "./Badge";
import { sourceStyle } from "./source-style";
import { ListSkeleton } from "./Skeleton";
import { ScreenHead } from "./shell-head";
import { useCachedList } from "./useCachedList";

/**
 * Does this row point at another tool's transcript rather than a GG Coder
 * session? Those need an import before they can be opened.
 */
function isForeignSession(session: RecentSession): boolean {
  return session.source === "claude-code" || session.source === "codex";
}

interface Props {
  /** Called after the agent has been re-pointed at `cwd` (+ optional session). */
  onChosen: (cwd: string, sessionPath?: string) => void;
  /** The project whose sessions to list. */
  projectPath: string;
}

/** How many of a project's sessions its list shows; search reaches the rest. */
const PROJECT_SESSIONS = 100;
/** Typing settles this long before a search goes to the daemon. */
const SEARCH_DEBOUNCE_MS = 200;

/** A project's saved sessions whose title matches `query`; null while none is ready. */
function useSessionSearch(projectPath: string | null, query: string): RecentSession[] | null {
  const [found, setFound] = useState<{ key: string; sessions: RecentSession[] } | null>(null);
  const q = query.trim();
  const key = `${projectPath ?? ""}\u0000${q}`;
  useEffect(() => {
    if (!projectPath || !q) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void listSessionPage(projectPath, { limit: PROJECT_SESSIONS, query: q })
        .then((page) => page.sessions)
        .catch(() => [])
        .then((sessions) => {
          if (!cancelled) setFound({ key, sessions });
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [projectPath, q, key]);
  return q && found?.key === key ? found.sessions : null;
}

/**
 * One project's sessions (sidebar → All sessions, and the More panel's back
 * key). Picking "New session" or a session re-points this window's agent at
 * the project. Projects themselves are opened from a folder on disk.
 */
export function ProjectPicker({ onChosen, projectPath }: Props): React.ReactElement {
  const name = projectPath.split(/[\\/]/).filter(Boolean).pop() ?? projectPath;
  const sessionList = useCachedList<RecentSession>(
    `sessions:project:${projectPath}`,
    async () => (await listSessionPage(projectPath, { limit: PROJECT_SESSIONS })).sessions,
  );
  const [sessionQuery, setSessionQuery] = useState("");
  const found = useSessionSearch(projectPath, sessionQuery);
  const { items: listed, loading: listLoading } = sessionList;
  // A search shows its matches from the project's whole history.
  const sessions = found ?? listed;
  const searchingSessions = sessionQuery.trim() !== "";
  const sessionsLoading = searchingSessions ? found === null : listLoading;
  // Listing the project's sessions failed; shown instead of "No previous sessions".
  const sessionsError = sessionList.error !== null;
  const [busy, setBusy] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);

  // Multi-window shortcuts work from here too, so you can cycle/arrange
  // before choosing a session.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      if (e.code === "Backquote" && !e.altKey) {
        e.preventDefault();
        void focusWindowByOffset(e.shiftKey ? -1 : 1);
      } else if (e.shiftKey && (e.key === "a" || e.key === "A") && !e.altKey) {
        e.preventDefault();
        void arrangeAllWindows();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function choose(cwd: string, sessionPath?: string): void {
    if (busy) return;
    setBusy(true);
    setResumeError(null);
    // Rust now resolves this command only after the daemon session is ready.
    // A failed resume therefore stays in the picker and shows its real cause.
    void selectProject(cwd, sessionPath)
      .then(() => onChosen(cwd, sessionPath))
      .catch((reason: unknown) => {
        setBusy(false);
        // A newer switch replaced this one: it opens instead, nothing failed.
        if (isSupersededSelection(reason)) return;
        const message = reason instanceof Error ? reason.message : String(reason);
        setResumeError(
          message
            .replace(/Run ["'`]?ggcoder login["'`]?/gi, "Use AI Providers to sign in")
            .replace(/ggcoder login/gi, "AI Providers"),
        );
      });
  }

  /**
   * Open a session row. A native row resumes directly; a Claude Code / Codex row
   * is imported into a real GG Coder session first, then opened by its new path.
   * The import is silent — from the user's side this is just "open that
   * conversation", which is why there is no separate import affordance.
   */
  function chooseSession(cwd: string, session: RecentSession): void {
    if (busy) return;
    if (!isForeignSession(session)) {
      choose(cwd, session.path);
      return;
    }
    setBusy(true);
    setResumeError(null);
    void importTranscript(session.path, cwd)
      .then((result) => {
        if (!result.ok) {
          setResumeError(`Could not import that conversation: ${result.error}`);
          setBusy(false);
          return;
        }
        // Re-enter the normal resume path with the freshly written session.
        setBusy(false);
        choose(cwd, result.sessionPath);
      })
      .catch((reason: unknown) => {
        setResumeError(
          `Could not import that conversation: ${
            reason instanceof Error ? reason.message : String(reason)
          }`,
        );
        setBusy(false);
      });
  }

  return (
    <div className="picker">
      <ScreenHead
        title={<span className="picker-title">{name}</span>}
        trail={
          <>
            <input
              className="picker-search"
              type="text"
              placeholder={"Search sessions\u2026"}
              value={sessionQuery}
              onChange={(e) => setSessionQuery(e.target.value)}
              aria-label="Search sessions"
            />
            <span className="picker-head-actions">
              <button
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => choose(projectPath)}
              >
                {"+ New session"}
              </button>
            </span>
          </>
        }
      />
      <div className="picker-list">
        {resumeError && (
          <div className="picker-error" role="alert">
            {resumeError}
          </div>
        )}
        {sessionsError && (
          <div className="picker-error" role="alert">
            <span>Couldn't load this project's sessions.</span>{" "}
            <button type="button" className="btn btn-sm btn-ghost" onClick={sessionList.reload}>
              Try again
            </button>
          </div>
        )}
        {sessionsLoading && <ListSkeleton rows={4} />}
        {!sessionsLoading && searchingSessions && sessions.length === 0 && (
          <div className="picker-empty" style={{ color: theme.textMuted }}>
            {`No sessions match \u201c${sessionQuery.trim()}\u201d`}
          </div>
        )}
        {!sessionsLoading && !searchingSessions && !sessionsError && sessions.length === 0 && (
          <div className="picker-empty">
            <span style={{ color: theme.textMuted }}>No previous sessions yet.</span>
            <button
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={() => choose(projectPath)}
            >
              {"+ New session"}
            </button>
          </div>
        )}
        {!sessionsLoading && sessions.length > 0 && (
          <div className="picker-reveal">
            {sessions.map((s) => (
              <button
                key={s.id}
                className="picker-item"
                disabled={busy}
                onClick={() => chooseSession(projectPath, s)}
                title={
                  isForeignSession(s)
                    ? `From ${sourceStyle(s.source ?? "").label} — opens as a GG Coder session`
                    : undefined
                }
              >
                <span className="picker-row">
                  <span className="picker-name picker-preview" style={{ color: theme.text }}>
                    {s.preview || "(no preview)"}
                  </span>
                  <Badge>{s.lastActiveDisplay}</Badge>
                </span>
                <span className="picker-meta" style={{ color: theme.textMuted }}>
                  {isForeignSession(s) && (
                    <Badge className="picker-source-tag">{sourceStyle(s.source ?? "").label}</Badge>
                  )}
                  {/* Search reads summaries only, so it has no count to show. */}
                  {s.messageCount > 0 && <Badge>{`${s.messageCount} msgs`}</Badge>}
                </span>
              </button>
            ))}
          </div>
        )}
        <ProjectWorktrees
          projectPath={projectPath}
          busy={busy}
          onOpen={(worktreePath) => choose(worktreePath)}
        />
      </div>
    </div>
  );
}
