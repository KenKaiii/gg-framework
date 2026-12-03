import type { GoalRecord } from "@kenkaiiii/gg-engine/internal/core/goals-store.js";
import {
  getGitBranch,
  getGitDirtyFileCount,
  isGitRepo,
  mayBeInGitRepo,
  type GitReadOptions,
} from "@kenkaiiii/gg-engine/internal/utils/git.js";
import { getGitHubRepoSlug } from "@kenkaiiii/gg-engine/internal/utils/github.js";

/**
 * The folder whose git state a window's titlebar shows (branch, uncommitted
 * files, GitHub, CI, Project Health). Normally the window's cwd. A Goal
 * window's cwd is the goal's own folder under `~/.gg/goals`, which is not a
 * repo, so it uses the first attached folder that is inside a git work tree:
 * the project the goal is actually changing.
 *
 * `settled` is false when a folder's check failed or timed out before the
 * choice was made, so the caller should resolve again with more time.
 */
export async function resolveGitCwd(
  cwd: string,
  goal: Pick<GoalRecord, "context"> | null,
  isRepo: (dir: string) => Promise<boolean> = isGitRepo,
): Promise<{ dir: string; settled: boolean }> {
  if (!goal) return { dir: cwd, settled: true };
  const folders = goal.context.filter((item) => item.kind === "folder");
  // Checked together; the first repo in the goal's order still wins.
  const answers = await Promise.all(folders.map((item) => isRepo(item.path).catch(() => null)));
  let settled = true;
  for (const [i, repo] of answers.entries()) {
    if (repo === null) settled = false;
    if (repo) return { dir: folders[i]!.path, settled };
  }
  return { dir: cwd, settled };
}

export interface GitState {
  branch: string | null;
  isRepo: boolean;
  dirtyFileCount: number;
  gitHubSlug: string | null;
  /**
   * False when git didn't answer whether this is a repo, or how many files
   * changed in one (a timeout on a busy machine): isRepo and dirtyFileCount
   * are then placeholders, and the caller should read again with more time.
   */
  settled: boolean;
}

/** Read a folder's git state; each part falls back on its own when git fails. */
export async function readGitState(dir: string, options: GitReadOptions = {}): Promise<GitState> {
  // Spawning git costs a few ms per call; Chat and Motion folders are never repos.
  if (!(await mayBeInGitRepo(dir))) {
    return { branch: null, isRepo: false, dirtyFileCount: 0, gitHubSlug: null, settled: true };
  }
  const [branch, isRepo, dirtyFileCount, gitHubSlug] = await Promise.all([
    getGitBranch(dir, options).catch(() => null),
    isGitRepo(dir, options).catch(() => null),
    getGitDirtyFileCount(dir, options).catch(() => null),
    getGitHubRepoSlug(dir).catch(() => null),
  ]);
  return {
    branch,
    isRepo: isRepo ?? false,
    dirtyFileCount: dirtyFileCount ?? 0,
    gitHubSlug,
    // Outside a repo the count fails by design; only a repo needs one.
    settled: isRepo === false || (isRepo === true && dirtyFileCount !== null),
  };
}
