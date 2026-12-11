import { useEffect, useState } from "react";
import {
  getGitOverview,
  openUrl,
  type AgentState,
  type ChangedFile,
  type GitHubItem,
  type GitOverview,
} from "./agent";
import { PaneHead, PreviewDivider, type HeadTarget } from "./AppPreview";
import { BranchPicker } from "./BranchPicker";
import { CIIndicator } from "./CIIndicator";
import { FileIcon } from "./FileIcon";
import { SidePanelTabs, type SidePanelTabItem } from "./SidePanelTabs";
import { RowsSkeleton } from "./Skeleton";
import { SolarIcon } from "./SolarIcon";
import { pluralize } from "./workspace-title";
import "./AppPreview.css";
import "./SidePanel.css";

/** Matches the sidecar's fetch limit (utils/git-overview.ts). */
const GITHUB_ITEM_LIMIT = 20;

type GitSection = "changes" | "branches" | "pulls" | "issues";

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

/**
 * The side panel's Git tab: the branch, the ship key full width on top, then
 * sub-tabs for the changed files, branches, pull requests and issues.
 * It reads the repo when it opens; GitHub lists are missing (not empty) when
 * `gh` can't be asked.
 */
export function GitPane({
  state,
  running,
  open,
  overlay,
  toolsHost = null,
  tabs = null,
  ship = null,
  onMoveToWorktree,
  onClose,
}: {
  state: AgentState | null;
  running: boolean;
  open: boolean;
  /** Narrow window: the panel lies over the chat (Esc goes back to it). */
  overlay: boolean;
  /** The window's title row when it runs across the window: the tools go there. */
  toolsHost?: HTMLElement | null;
  /** The side panel's tab row, over everything else. */
  tabs?: React.ReactNode;
  /** The ship key, drawn as the full-width main action. */
  ship?: React.ReactNode;
  /** Re-open this window in a branch's own worktree; undefined where a window can't move. */
  onMoveToWorktree?: (path: string, sessionPath: string | null) => Promise<void>;
  onClose: () => void;
}): React.ReactElement {
  const branch = state?.gitBranch ?? null;
  const dirty = state?.gitDirtyFileCount ?? 0;
  const repo = state?.gitHubRepoUrl ?? null;
  const target: HeadTarget = toolsHost ? (open ? toolsHost : null) : "inline";
  const [data, setData] = useState<GitOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<GitSection>(lastSection);
  const pick = (next: GitSection): void => {
    lastSection = next;
    setPicked(next);
  };

  useEffect(() => {
    let cancelled = false;
    getGitOverview()
      .then((overview) => {
        if (!cancelled) {
          setData(overview);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // Re-read when the repo moves (a commit from the ship key).
  }, [branch, dirty]);

  useEffect(() => {
    if (!open || !overlay) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, overlay, onClose]);

  const pulls = data?.pulls?.length ?? state?.gitHubPRs ?? null;
  const issues = data?.issues?.length ?? state?.gitHubIssues ?? null;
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
  const section = sections.some((s) => s.id === picked) ? picked : "changes";
  return (
    <section className="pv git-pane" id="git-pane" aria-label="Git">
      {!overlay && <PreviewDivider label="Resize the panel" />}
      {tabs}
      <PaneHead
        target={target}
        label="Git"
        meta={
          <>
            <SolarIcon name="branch" size={12} />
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
            <SolarIcon name="globe" />
          </button>
        )}
      </PaneHead>
      {ship}
      <SidePanelTabs
        label="Git"
        className="sp-subtabs"
        tabs={sections}
        selected={section}
        idPrefix="git-sec"
        panelId="git-sec-panel"
        onSelect={pick}
      />
      <div
        className="sp-body git-pane-body"
        id="git-sec-panel"
        role="tabpanel"
        aria-labelledby={`git-sec-${section}`}
      >
        {section === "changes" &&
          (failed ? (
            <p className="sp-empty">Couldn&apos;t read this project&apos;s git status.</p>
          ) : !data ? (
            <RowsSkeleton label="Reading git status…" />
          ) : (
            <ChangesList files={data.changes} />
          ))}
        {section === "branches" && (
          <div className="git-pane-branches git-panel">
            <BranchPicker running={running} onMoveToWorktree={onMoveToWorktree} />
          </div>
        )}
        {section === "pulls" &&
          repo &&
          (data ? (
            <GitHubList items={data.pulls} kind="pull requests" more={`${repo}/pulls`} />
          ) : (
            !failed && <RowsSkeleton label="Asking GitHub…" />
          ))}
        {section === "issues" &&
          repo &&
          (data ? (
            <GitHubList items={data.issues} kind="issues" more={`${repo}/issues`} />
          ) : (
            !failed && <RowsSkeleton label="Asking GitHub…" />
          ))}
      </div>
    </section>
  );
}

function ChangesList({ files }: { files: readonly ChangedFile[] }): React.ReactElement {
  if (files.length === 0) return <p className="sp-empty">Nothing to commit.</p>;
  return (
    <ul className="sp-list" aria-label="Changes">
      {files.map((file) => {
        const slash = file.path.lastIndexOf("/");
        const name = file.path.slice(slash + 1);
        return (
          <li key={file.path}>
            <div className="sp-row" data-dust="" title={file.path}>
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
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function GitHubList({
  items,
  kind,
  more,
}: {
  items: GitHubItem[] | null;
  kind: string;
  more: string;
}): React.ReactElement {
  if (items === null) {
    return (
      <p className="sp-empty">
        Couldn&apos;t ask GitHub. Sign in with <code>gh auth login</code> to see {kind} here.
      </p>
    );
  }
  if (items.length === 0) return <p className="sp-empty">No open {kind}.</p>;
  return (
    <ul className="sp-list" aria-label={kind}>
      {items.map((item) => (
        <li key={item.number}>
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
        </li>
      ))}
      {items.length >= GITHUB_ITEM_LIMIT && (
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
