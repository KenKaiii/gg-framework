import type { TurnReview } from "./agent";
import { GitReviewPane } from "./GitReviewPane";
import { memo, startTransition, useEffect, useState } from "react";
import {
  getGitHubPage,
  investigateIssue,
  openSessionWindow,
  getGitOverview,
  openUrl,
  type AgentState,
  type ChangedFile,
  type GitHubItem,
  type GitHubListKind,
  type GitHubPage,
  type GitOverview,
} from "./agent";
import { PaneHead, PreviewDivider, type HeadTarget } from "./AppPreview";
import { BranchPicker } from "./BranchPicker";
import { CIIndicator } from "./CIIndicator";
import { FileIcon, loadFileIcons } from "./FileIcon";
import { SidePanelTabs, type SidePanelTabItem } from "./SidePanelTabs";
import { RowsSkeleton, Skeleton } from "./Skeleton";
import { Icon } from "./Icon";
import { pluralize } from "./workspace-title";
import "./AppPreview.css";
import "./SidePanel.css";

export type GitSection = "changes" | "branches" | GitHubListKind;

const FIRST = { index: 0, pages: [] as GitHubPage[], loading: false, failed: false };

function useGitHubPages(kind: GitHubListKind, data: GitOverview | null, repo: string | null) {
  const first = data?.[kind] ?? null;
  const info = data?.pagination?.[kind];
  const [view, setView] = useState(FIRST);
  // A local edit refreshes the overview, but needn't send either list back to page one.
  useEffect(() => setView(FIRST), [repo, info?.nextCursor, info?.totalCount]);
  const { pages, loading, failed } = view;
  const index = info ? view.index : 0;
  const page = pages[index - 1];
  const items = page?.items ?? first;
  const { totalCount, nextCursor } = page?.pageInfo ?? info ?? {};
  const offset = index * (first?.length ?? 0);
  const range = items?.length ? `${offset + 1}–${offset + items.length} of ${totalCount}` : null;

  const previous = () => setView({ ...view, index: index - 1, failed: false });
  const next = async () => {
    if (loading || !nextCursor) return;
    if (pages[index]) {
      setView({ ...view, index: index + 1 });
      return;
    }
    const pending = { ...view, loading: true, failed: false };
    setView(pending);
    const result = await getGitHubPage(kind, nextCursor).catch(() => null);
    setView((current) => {
      // The repo or first page may have changed during the request.
      if (current !== pending) return current;
      if (!result) return { ...view, failed: true };
      return { ...FIRST, index: index + 1, pages: [...pages, result] };
    });
  };
  return {
    items,
    totalCount,
    index,
    range,
    loading,
    failed,
    previous: index ? previous : null,
    next: nextCursor ? next : null,
  };
}

// The sub-tab the user last picked, for as long as the window runs: the pane remounts on every open.
let lastSection: GitSection = "changes";

/** Back to Changes (tests that open the pane more than once). */
export function forgetGitSection(): void {
  lastSection = "changes";
}

const STATUS_WORD: Readonly<Record<ChangedFile["status"], string>> = {
  M: "Modified",
  A: "Added",
  D: "Deleted",
  R: "Renamed",
};

export type GitPaneState = Pick<
  AgentState,
  | "cwd"
  | "ggWorktreeOf"
  | "isGitRepo"
  | "gitBranch"
  | "gitDirtyFileCount"
  | "gitHubRepoUrl"
  | "gitHubPRs"
  | "gitHubIssues"
  | "gitHubCI"
>;

/**
 * The side panel's Git tab: the branch, the ship key full width on top, then
 * sub-tabs for the changed files, branches, pull requests and issues.
 * It reads the repo when it opens; GitHub lists are missing (not empty) when
 * `gh` can't be asked.
 */
export function GitPane({
  shareId,
  review,
  reviewOpen,
  onNotes,
  state,
  pending = false,
  running,
  open,
  overlay,
  toolsHost = null,
  tabs = null,
  view,
  returnBranch,
  ship = null,
  onMoveToWorktree,
  onClose,
}: {
  shareId?: string;
  review?: TurnReview;
  reviewOpen?: boolean;
  onNotes?: (text: string, label: string) => Promise<boolean>;
  state: GitPaneState | null;
  pending?: boolean;
  running: boolean;
  open: boolean;
  /** Narrow window: the panel lies over the chat (Esc goes back to it). */
  overlay: boolean;
  /** The window's title row when it runs across the window: the tools go there. */
  toolsHost?: HTMLElement | null;
  /** The side panel's tab row, over everything else. */
  tabs?: React.ReactNode;
  /** The section selected in the shared workspace tab row. */
  view?: GitSection;
  returnBranch?: string;
  ship?: React.ReactNode;
  /** Re-open this window in a branch's own worktree; undefined where a window can't move. */
  onMoveToWorktree?: (path: string, sessionPath: string | null) => Promise<void>;
  onClose: () => void;
}): React.ReactElement {
  const branch = state?.gitBranch ?? null;
  const dirty = state?.gitDirtyFileCount ?? 0;
  const repo = state?.gitHubRepoUrl ?? null;
  const target: HeadTarget = toolsHost ? (open ? toolsHost : null) : "inline";
  const checkout = state?.cwd ?? null;
  const [snapshot, setSnapshot] = useState<{
    repo: string | null;
    checkout: string | null;
    data: GitOverview;
  } | null>(null);
  const data = snapshot?.repo === repo && snapshot.checkout === checkout ? snapshot.data : null;
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<GitSection>(lastSection);
  const pick = (next: GitSection): void => {
    lastSection = next;
    setPicked(next);
  };

  // Resolve the icon chunk while parked, not halfway through painting a long list.
  useEffect(() => {
    if (!open && dirty > 0) void loadFileIcons();
  }, [open, dirty]);

  useEffect(() => {
    if (pending) return;
    let cancelled = false;
    getGitOverview()
      .then((overview) => {
        if (!cancelled) {
          startTransition(() => {
            setSnapshot({ repo, checkout, data: overview });
            setFailed(false);
          });
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // Re-read when the repo moves (a commit from the ship key).
  }, [branch, dirty, repo, checkout, pending]);

  useEffect(() => {
    if (!open || !overlay) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, overlay, onClose]);

  const pullPages = useGitHubPages("pulls", data, repo);
  const issuePages = useGitHubPages("issues", data, repo);
  const pulls = pullPages.totalCount ?? state?.gitHubPRs ?? pullPages.items?.length ?? null;
  const issues = issuePages.totalCount ?? state?.gitHubIssues ?? issuePages.items?.length ?? null;
  const changes = data ? data.changes.length : dirty;
  const sections: Array<SidePanelTabItem<GitSection>> = [
    {
      id: "changes",
      label: "Changes",
      title: "Files changed since the last commit",
      count: changes,
      countLabel: pluralize(changes, "changed file", "changed files"),
    },
    { id: "branches", label: "Branches", title: "Switch or start a branch" },
  ];
  if (repo)
    sections.push(
      {
        id: "pulls",
        label: "Pull requests",
        title: "This repo's open pull requests",
        count: pulls,
        countLabel:
          pulls === null ? undefined : pluralize(pulls, "open pull request", "open pull requests"),
      },
      {
        id: "issues",
        label: "Issues",
        title: "This repo's open issues",
        count: issues,
        countLabel: issues === null ? undefined : pluralize(issues, "open issue", "open issues"),
      },
    );
  // Pull requests and Issues go when the project has no GitHub repo.
  const wanted = view ?? picked;
  const section = sections.some((s) => s.id === wanted) ? wanted : "changes";
  const list = section === "issues" ? issuePages : section === "pulls" ? pullPages : null;
  const kind = section === "issues" ? "issues" : "pull requests";
  return (
    <section className="pv git-pane" id="git-pane" aria-label="Git">
      {!overlay && <PreviewDivider label="Resize the panel" />}
      {tabs}
      <PaneHead
        target={target}
        label="Git"
        meta={
          <>
            <Icon name="branch" size={12} />
            {branch ?? "Git"} ·{" "}
            {dirty > 0 ? pluralize(dirty, "uncommitted file", "uncommitted files") : "Clean"}
          </>
        }
      >
        <CIIndicator ci={state?.gitHubCI ?? null} />
        {repo && (
          <button
            type="button"
            className="key key-sm key-icon"
            aria-label="Open on GitHub"
            title="Open on GitHub"
            onClick={() => void openUrl(repo)}
          >
            <Icon name="globe" />
          </button>
        )}
        {view && ship}
      </PaneHead>
      {!view && ship}
      {!view && (
        <SidePanelTabs
          label="Git"
          className="sp-subtabs"
          tabs={sections}
          selected={section}
          idPrefix="git-sec"
          panelId="git-sec-panel"
          onSelect={pick}
        />
      )}
      <div
        key={`${section}-${list?.index ?? 0}`}
        className="sp-body git-pane-body"
        id="git-sec-panel"
        role="tabpanel"
        aria-labelledby={view ? `side-panel-${section}` : `git-sec-${section}`}
      >
        {section === "changes" &&
          (failed ? (
            <p className="sp-empty">Couldn&apos;t read this project&apos;s git status.</p>
          ) : (
            <GitReviewPane
              pending={pending || !data}
              shareId={shareId}
              key={`${checkout}:${review?.runId ?? ""}:${reviewOpen}`}
              turn={review}
              initialTurn={reviewOpen}
              running={running}
              onSend={onNotes}
            >
              {(openFile) =>
                data ? (
                  <ChangesList files={data.changes} onFile={openFile} />
                ) : (
                  <RowsSkeleton label="Reading git status…" />
                )
              }
            </GitReviewPane>
          ))}
        {section === "branches" && (
          <div className="git-pane-branches">
            <BranchPicker
              checkout={pending ? null : checkout}
              running={running}
              onMoveToWorktree={onMoveToWorktree}
              returnBranch={returnBranch}
              dirty={dirty}
            />
          </div>
        )}
        {list &&
          repo &&
          (!data && !failed ? (
            <RowsSkeleton label="Asking GitHub…" />
          ) : (
            <GitHubList
              key={repo}
              repo={repo}
              items={list.items}
              kind={kind}
              more={data?.pagination ? undefined : `${repo}/${section}`}
              first={list.index === 0}
            />
          ))}
      </div>
      {list && (list.previous || list.next) && (
        <div className="sp-tools git-pager" role="group" aria-label={`Pages of ${kind}`}>
          <span className="sp-meta" aria-live="polite">
            {list.loading ? (
              <>
                <Skeleton width="8em" />
                <span className="sr-only">Loading page…</span>
              </>
            ) : list.failed ? (
              "Couldn’t load page. Try again."
            ) : (
              list.range
            )}
          </span>
          <button
            type="button"
            className="key sp-icon"
            title="Previous page"
            aria-label="Previous page"
            disabled={list.loading || !list.previous}
            onClick={list.previous ?? undefined}
          >
            <Icon name="back" size={14} />
          </button>
          <button
            type="button"
            className="key sp-icon"
            title="Next page"
            aria-label="Next page"
            disabled={list.loading || !list.next}
            onClick={list.next ?? undefined}
          >
            <Icon name="chevr" size={14} />
          </button>
        </div>
      )}
    </section>
  );
}

const ChangesList = memo(function ChangesList({
  files,
  onFile,
}: {
  files: readonly ChangedFile[];
  onFile: (path: string) => void;
}): React.ReactElement {
  if (files.length === 0) return <p className="sp-empty">Nothing to commit.</p>;
  return (
    <ul className="sp-list" aria-label="Changes">
      {files.map((file) => {
        const slash = file.path.lastIndexOf("/");
        const name = file.path.slice(slash + 1);
        return (
          <li key={file.path}>
            <button
              type="button"
              className="sp-row"
              data-dust=""
              title={file.path}
              data-review-file={file.path}
              onClick={() => onFile(file.path)}
            >
              <span className="sp-row-icon">
                <FileIcon name={name} />
              </span>
              <span className="sp-row-text">
                <span className="sp-row-name">{name}</span>
                {slash > 0 && <span className="sp-row-detail">{file.path.slice(0, slash)}</span>}
              </span>
              <span className="sp-row-end">
                {file.added === null && file.removed === null ? (
                  <span className="git-bin">{file.status === "A" ? "new" : "binary"}</span>
                ) : (
                  <span className="git-delta">
                    {!!file.added && <span className="git-add">+{file.added}</span>}
                    {!!file.removed && <span className="git-del">&minus;{file.removed}</span>}
                  </span>
                )}
                <span className="git-st" data-st={file.status} title={STATUS_WORD[file.status]}>
                  {file.status}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
});

function GitHubList({
  repo,
  items,
  kind,
  more,
  first,
}: {
  repo: string;
  items: GitHubItem[] | null;
  kind: string;
  more?: string;
  first: boolean;
}): React.ReactElement {
  if (items === null) {
    return (
      <p className="sp-empty">
        Couldn&apos;t ask GitHub. Sign in with <code>gh auth login</code> to see {kind} here.
      </p>
    );
  }
  if (items.length === 0)
    return (
      <p className="sp-empty">
        {first ? "No open" : "No more open"} {kind}.
      </p>
    );
  return (
    <ul className="sp-list" aria-label={kind}>
      {items.map((item) => (
        <li key={item.number} className={kind === "issues" ? "git-issue" : undefined}>
          <button
            type="button"
            className="sp-row"
            data-dust=""
            title={`Open #${item.number} on GitHub`}
            onClick={() => void openUrl(item.url)}
          >
            <span className="sp-row-icon git-num" aria-hidden="true">
              #
            </span>
            <span className="sp-row-text">
              <span className="sp-row-name">{item.title}</span>
              <span className="sp-row-detail">#{item.number}</span>
            </span>
            {/* ui-design: keep middot-join — the Git panel's existing "Draft · author" readout, moved as is. */}
            <span className="sp-row-end">
              {item.draft ? "Draft · " : ""}
              {item.author}
            </span>
          </button>
          {kind === "issues" && <InvestigateIssue repo={repo} item={item} />}
        </li>
      ))}
      {more && (
        <li>
          <button
            type="button"
            className="sp-row git-more"
            data-dust=""
            title={`See all ${kind} on GitHub`}
            onClick={() => void openUrl(more)}
          >
            <span className="sp-row-text">See all {kind} on GitHub</span>
          </button>
        </li>
      )}
    </ul>
  );
}

function InvestigateIssue({ repo, item }: { repo: string; item: GitHubItem }) {
  const [state, setState] = useState<"idle" | "busy" | "confirm" | "started" | "failed">("idle");
  const number = item.number;
  const investigate = async (confirmExtraUsage = false) => {
    setState("busy");
    try {
      if (item.url.toLowerCase() !== `${repo.toLowerCase()}/issues/${number}`)
        throw new Error("Issue changed");
      const result = await investigateIssue({
        repo: repo.replace(/^https:\/\/github\.com\//, ""),
        number,
        confirmExtraUsage,
      });
      if (result.state === "existing") {
        await openSessionWindow({ mode: "code", cwd: result.cwd, sessionPath: result.sessionPath });
        setState("idle");
      } else setState(result.state);
    } catch {
      setState("failed");
    }
  };
  return (
    <>
      <button
        type="button"
        className="key"
        disabled={state === "busy" || state === "confirm"}
        title={`Investigate #${number} read-only`}
        onClick={() => void investigate()}
      >
        {state === "started"
          ? "Open investigation"
          : state === "busy"
            ? "Checking…"
            : "Investigate"}
      </button>
      {state === "confirm" && (
        <div className="git-investigate-note" role="group" aria-label={`Investigate #${number}`}>
          <span>
            Start a read-only background conversation for #{number}? This counts toward your model
            usage and may cost extra.
          </span>
          <button type="button" className="key" onClick={() => void investigate(true)}>
            Start investigation
          </button>
          <button type="button" className="key" onClick={() => setState("idle")}>
            Cancel
          </button>
        </div>
      )}
      {state === "failed" && (
        <span className="git-investigate-note" role="alert">
          Couldn’t open the investigation. Check GitHub and your model.
        </span>
      )}
    </>
  );
}
