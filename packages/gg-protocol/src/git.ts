import type { ProofSummary } from "./proof.js";
/** An open issue or pull request on the project's GitHub repo. */
export interface GitHubItem {
  number: number;
  title: string;
  url: string;
  author: string;
  updatedAt: string;
  /** Pull requests only. */
  draft?: boolean;
}

export type GitHubListKind = "issues" | "pulls";

export interface GitHubPageInfo {
  totalCount: number;
  // Opaque GitHub cursor, null on the last page.
  nextCursor: string | null;
}

export interface GitHubPage {
  items: GitHubItem[];
  pageInfo: GitHubPageInfo;
}

export interface ChangedFile {
  path: string;
  /** null for binary files, which have no line counts. */
  added: number | null;
  removed: number | null;
  /** M modified, A added (incl. untracked), D deleted, R renamed. */
  status: "M" | "A" | "D" | "R";
}

/**
 * Everything the app's Git panel shows for a project. Each half fails on its
 * own: no `gh` (or a non-GitHub origin) still lists the changes.
 */
export interface GitOverview {
  /** null when GitHub couldn't be asked (no gh, not signed in, not GitHub). */
  issues: GitHubItem[] | null;
  pulls: GitHubItem[] | null;
  // Older sidecars return only the first two lists, without paging.
  pagination?: Record<GitHubListKind, GitHubPageInfo | null>;
  changes: ChangedFile[];
}

/** Title-bar CI progress only. Never verification evidence. */
export interface GitHubCI {
  key: string;
  url: string;
  total: number;
  completed: number;
  failed: number;
  active: boolean;
  conclusion: "success" | "failure" | "cancelled" | null;
  stale?: boolean;
}

/** What the Git panel's ship button reads before it picks an action. */
export interface GitShipState {
  /** Tracked text changes against HEAD, when Git could count them. */
  lines?: { added: number; removed: number };
  /** null on a detached HEAD. */
  branch: string | null;
  /** origin's default branch (`origin/HEAD`, else local main/master), or null. */
  defaultBranch: string | null;
  hasRemote: boolean;
  /** The branch's upstream ("origin/main"), or null when it has none. */
  upstream: string | null;
  /** Commits not on the remote yet. */
  ahead: number;
  /** Remote commits not here yet. */
  behind: number;
  /** Changed files `add -A` would stage. */
  changes: number;
  /** `gh` is installed, signed in, and origin is on GitHub. */
  gh: boolean;
  /** The branch's open pull request, or null. */
  pr: { number: number; url: string } | null;
  /** PR that merged this exact tip into the default branch. Absent on older sidecars. */
  mergedPr?: number;
}

export type GitShipActionKind =
  "commit" | "commit_push" | "commit_push_pr" | "push" | "push_pr" | "pull" | "blocked" | "none";

/** The ship button's one action for the repo's current state. */
export interface GitShipAction {
  kind: GitShipActionKind;
  /** The button's words, e.g. "Commit & push to main". */
  label: string;
  /** Where it goes ("main", "origin/feature"), or null. */
  target: string | null;
  /** Plain-language why, for `blocked` and `none`; else null. */
  reason: string | null;
  /** On the default branch with changes: "Open a PR instead" is offered. */
  canBranch: boolean;
}

export interface GitShipStatus {
  state: GitShipState;
  action: GitShipAction;
  /** Why shipping is unavailable right now (the agent is working), or null. */
  locked: string | null;
  /**
   * Whether a new pull request gets the project's latest Proof (opt-in per
   * project, off by default), and that Proof. Absent from older sidecars.
   */
  proof?: { publish: boolean; latest: ProofSummary | null };
}

export interface GitCommitMessage {
  subject: string;
  body: string;
  /** False when the AI couldn't write one and this is the plain fallback. */
  generated: boolean;
}

export interface GitShipResult {
  kind: GitShipActionKind;
  branch: string | null;
  /** Short hash of the new commit, or null when nothing was committed. */
  commit: string | null;
  pushed: boolean;
  pulled: boolean;
  pr: { number: number; url: string } | null;
  /** The branch "Open a PR instead" created, or null. */
  createdBranch: string | null;
}

/** `POST /git/ship`: git's own words come back on failure, for the confirm modal. */
export type GitShipResponse =
  { ok: true; result: GitShipResult } | { ok: false; error: string; detail: string };

export interface GitSelection {
  paths: string[];
  /** A complete commit snapshot, rather than individually picked staged paths. */
  whole?: true;
  /** Absent for staged selections. Otherwise the Git tree of all working changes. */
  worktree?: string;
  /** Binds the commit to the session, checkout, index and worktree. */
  fingerprint: string;
}
export interface GitReview {
  /** One combined patch for Commit; null when only the file summary fits. */
  commitPatch?: string | null;
  files: { path: string; previous?: string; patch: string }[];
  selection: GitSelection;
  omitted?: string;
}

export type GitMergeTask = { task: string } & (
  | { status: "not-checked"; reason: string }
  | {
      status: "checked";
      uncommitted: boolean;
      newConflicts: string[];
      existingConflicts: string[];
      resolvedConflicts: string[];
      overlapOnly: string[];
    }
);

export interface GitMergeImpact {
  fingerprint: string;
  tasks: GitMergeTask[];
}

export interface TurnReview {
  conversationId: string;
  runId: string;
  count: number;
  uncertain: boolean;
  omitted?: string;
}

export type TurnUndo = { patch: string; confirmation: string } | { recovery: string };

export interface IssueInvestigationRequest {
  repo: string;
  number: number;
  confirmExtraUsage: boolean;
}

export type IssueInvestigationResponse = IssueInvestigationRequest &
  ({ state: "confirm" } | { state: "started" | "existing"; cwd: string; sessionPath: string });
