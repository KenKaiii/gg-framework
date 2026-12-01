import { useEffect, useState } from "react";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import { XIcon } from "@phosphor-icons/react";
import { theme } from "./theme";
import { ProjectWorktrees } from "./ProjectWorktrees";
import {
  waitForReady,
  listProjects,
  setProjectHidden,
  listSessionPage,
  selectProject,
  importTranscript,
  getSettings,
  focusWindowByOffset,
  arrangeAllWindows,
  type DiscoveredProject,
  type RecentSession,
} from "./agent";
import { Badge } from "./Badge";
import { sourceStyle } from "./source-style";
import { ListSkeleton } from "./Skeleton";
import { ScreenHead } from "./shell-head";
import { useCachedList } from "./useCachedList";
import { NewProjectModal } from "./NewProjectModal";
import { toast } from "./toast";

/**
 * Does this row point at another tool's transcript rather than a GG Coder
 * session? Those need an import before they can be opened.
 */
function isForeignSession(session: RecentSession): boolean {
  return session.source === "claude-code" || session.source === "codex";
}

interface Props {
  /** Called after the agent has been re-pointed at `cwd` (+ optional session). */
  onChosen: (cwd: string) => void;
  /**
   * When set, open straight to this project's session list (used by the "back
   * to sessions" affordance from inside a project). Falls back to the full
   * project list if the path isn't among the discovered projects.
   */
  initialProjectPath?: string | null;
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

/** A stand-in for a project not yet discovered: its folder name and path. */
function projectFromPath(path: string): DiscoveredProject {
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  return { name, path, lastActiveMs: 0, lastActiveDisplay: "", sources: [] };
}

/**
 * Full-window project chooser shown when a window has no project yet. Lists
 * every known project (ggcoder/Claude Code/Codex). Selecting one reveals its
 * latest sessions; picking "New session" or an existing session re-points this
 * window's agent at that project cwd.
 */
export function ProjectPicker({ onChosen, initialProjectPath }: Props): React.ReactElement {
  // Both lists are shown at once on a return visit and refreshed quietly
  // (see useCachedList). Discovery failing shows "Couldn't load" instead of
  // "No projects yet", but only when there's no earlier list to show.
  const projectList = useCachedList<DiscoveredProject>("projects", async () => {
    // The window's sidecar serves project discovery; wait for it before asking.
    await waitForReady();
    return listProjects();
  });
  const { items: projects, loading } = projectList;
  const loadError = projectList.error !== null;
  // Deep-linked from an open project, the picker starts in that project's
  // sessions at once: its name comes from the path, and the list loads behind
  // it. Waiting for discovery first flashed "Choose a project" (and its Open
  // existing / New project buttons) on every trip back from a session.
  const [selected, setSelected] = useState<DiscoveredProject | null>(() =>
    initialProjectPath ? projectFromPath(initialProjectPath) : null,
  );
  const sessionList = useCachedList<RecentSession>(
    selected ? `sessions:project:${selected.path}` : null,
    async () =>
      selected ? (await listSessionPage(selected.path, { limit: PROJECT_SESSIONS })).sessions : [],
  );
  const [sessionQuery, setSessionQuery] = useState("");
  const found = useSessionSearch(selected?.path ?? null, sessionQuery);
  const { items: listed, loading: listLoading } = sessionList;
  // A search shows its matches from the project's whole history.
  const sessions = found ?? listed;
  const searchingSessions = sessionQuery.trim() !== "";
  const sessionsLoading = searchingSessions ? found === null : listLoading;
  // Listing the selected project's sessions failed; shown instead of
  // "No previous sessions".
  const sessionsError = sessionList.error !== null;
  const [busy, setBusy] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [projectsRoot, setProjectsRoot] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [query, setQuery] = useState("");

  const q = query.trim().toLowerCase();
  const filteredProjects = q
    ? projects.filter((p) => p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q))
    : projects;

  // Multi-window shortcuts work from the picker too, so you can cycle/arrange
  // before choosing a project.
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

  useEffect(() => {
    let cancelled = false;
    // Settings are read natively (Rust) — no sidecar wait needed.
    void getSettings()
      .then((s) => {
        if (!cancelled && s) setProjectsRoot(s.projectsRoot);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Deep-linked: once discovery answers, swap the placeholder for the real
  // project (name, sources). Not among them: fall back to the project list.
  useEffect(() => {
    if (!initialProjectPath || loading || loadError) return;
    const match = projects.find((proj) => proj.path === initialProjectPath);
    setSelected((open) => {
      if (open?.path !== initialProjectPath) return open;
      return match ?? null;
    });
  }, [initialProjectPath, loading, loadError, projects]);

  /**
   * Drop a project from the list and persist the decision. Removed optimistically
   * because discovery is a multi-store filesystem scan — re-listing to confirm
   * would leave the row sitting there for a visible beat.
   */
  function hideProject(project: DiscoveredProject): void {
    const index = projects.findIndex((p) => p.path === project.path);
    projectList.setItems((prev) => prev.filter((p) => p.path !== project.path));
    void setProjectHidden(project.path, true).catch(() => {
      // Persisting failed, so the row is still real: put it back at its old
      // position rather than leaving the list disagreeing with what the next
      // launch will show. Rows are sorted by recency server-side, so restoring
      // by index preserves that order without duplicating the sort here.
      projectList.setItems((prev) => {
        if (prev.some((p) => p.path === project.path)) return prev;
        const next = [...prev];
        next.splice(index < 0 ? next.length : index, 0, project);
        return next;
      });
    });
  }

  function openProject(project: DiscoveredProject): void {
    setSelected(project);
    setResumeError(null);
  }

  function choose(cwd: string, sessionPath?: string): void {
    if (busy) return;
    setBusy(true);
    setResumeError(null);
    // Rust now resolves this command only after the daemon session is ready.
    // A failed resume therefore stays in the picker and shows its real cause.
    void selectProject(cwd, sessionPath)
      .then(() => onChosen(cwd))
      .catch((reason: unknown) => {
        const message = reason instanceof Error ? reason.message : String(reason);
        setResumeError(
          message
            .replace(/Run ["'`]?ggcoder login["'`]?/gi, "Use AI Providers to sign in")
            .replace(/ggcoder login/gi, "AI Providers"),
        );
        setBusy(false);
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

  // Open an existing folder from disk as a project. The native folder picker is
  // directories-only (that's where projects live); a chosen path re-points this
  // window's agent exactly like selecting a discovered project.
  function openExisting(): void {
    if (busy) return;
    void openFolderDialog({
      directory: true,
      multiple: false,
      title: "Open existing project",
    })
      .then((picked) => {
        if (typeof picked !== "string") return;
        // Removed from the sidebar earlier? Opening it again brings it back.
        void setProjectHidden(picked, false).catch(() => {});
        choose(picked);
      })
      .catch((e: unknown) => toast(`Couldn't open the folder picker: ${String(e)}`, "error"));
  }

  return (
    <div className="picker">
      <ScreenHead
        title={
          <>
            <span className="picker-title">{selected ? selected.name : "Choose a project"}</span>
            {!selected && !loading && !loadError && <Badge>{projects.length}</Badge>}
          </>
        }
        trail={
          <>
            {!selected && !loading && projects.length > 0 && (
              <input
                className="picker-search"
                type="text"
                placeholder={"Search projects\u2026"}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search projects"
              />
            )}
            {selected && (
              <input
                className="picker-search"
                type="text"
                placeholder={"Search sessions\u2026"}
                value={sessionQuery}
                onChange={(e) => setSessionQuery(e.target.value)}
                aria-label="Search sessions"
              />
            )}
            <span className="picker-head-actions">
              {selected ? (
                <button
                  className="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => choose(selected.path)}
                >
                  {"+ New session"}
                </button>
              ) : (
                <>
                  <button
                    className="btn btn-ghost btn-sm"
                    aria-label="Open existing"
                    disabled={busy}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={openExisting}
                  >
                    <span>
                      Open<span className="head-long"> existing</span>
                    </span>
                  </button>
                  <button
                    className="btn btn-primary btn-sm"
                    aria-label="+ New project"
                    onClick={() => setShowNew(true)}
                  >
                    <span>
                      + New<span className="head-long"> project</span>
                    </span>
                  </button>
                </>
              )}
            </span>
          </>
        }
      />

      {!selected ? (
        <div className="picker-list">
          {loading && <ListSkeleton rows={6} />}
          {!loading && loadError && (
            <div className="picker-empty" role="alert">
              <span style={{ color: theme.textMuted }}>Couldn't load your projects.</span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={projectList.reload}>
                Try again
              </button>
            </div>
          )}
          {!loading && !loadError && projects.length === 0 && (
            <div className="picker-empty">
              <span style={{ color: theme.textMuted }}>No projects yet.</span>
              <span style={{ display: "flex", gap: "var(--space-4)" }}>
                <button
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={openExisting}
                >
                  {"Open existing"}
                </button>
                <button className="btn btn-primary btn-sm" onClick={() => setShowNew(true)}>
                  {"+ New project"}
                </button>
              </span>
            </div>
          )}
          {!loading && projects.length > 0 && filteredProjects.length === 0 && (
            <div className="picker-empty" style={{ color: theme.textMuted }}>
              {`No projects match \u201c${query.trim()}\u201d`}
            </div>
          )}
          {!loading && filteredProjects.length > 0 && (
            <div className="picker-reveal">
              {filteredProjects.map((p) => (
                <div key={p.path} className="picker-item-wrap">
                  <button className="picker-item" onClick={() => openProject(p)} title={p.path}>
                    <span className="picker-row">
                      <span className="picker-name" style={{ color: theme.text }}>
                        {p.name}
                      </span>
                      <Badge>{p.lastActiveDisplay}</Badge>
                    </span>
                    {/* Where the project comes from, as tinted glass pills. */}
                    <span className="picker-sources">
                      {p.sources.map((s) => {
                        const { label } = sourceStyle(s);
                        return <Badge key={s}>{label}</Badge>;
                      })}
                    </span>
                  </button>
                  <button
                    className="picker-hide"
                    aria-label={`Hide ${p.name}`}
                    title="Hide from this list"
                    onClick={() => hideProject(p)}
                  >
                    {/* The same drawn X as the modal close buttons: a text ×
                        sits low and off-centre in a round button. */}
                    <XIcon size={12} weight="bold" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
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
                onClick={() => choose(selected.path)}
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
                  onClick={() => chooseSession(selected.path, s)}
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
                      <Badge className="picker-source-tag">
                        {sourceStyle(s.source ?? "").label}
                      </Badge>
                    )}
                    {/* Search reads summaries only, so it has no count to show. */}
                    {s.messageCount > 0 && <Badge>{`${s.messageCount} msgs`}</Badge>}
                  </span>
                </button>
              ))}
            </div>
          )}
          <ProjectWorktrees
            projectPath={selected.path}
            busy={busy}
            onOpen={(worktreePath) => choose(worktreePath)}
          />
        </div>
      )}

      {showNew && (
        <NewProjectModal
          projectsRoot={projectsRoot}
          onClose={() => setShowNew(false)}
          onCreated={(cwd) => {
            setShowNew(false);
            onChosen(cwd);
          }}
        />
      )}
    </div>
  );
}
