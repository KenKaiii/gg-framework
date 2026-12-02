import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { FEATURE_MAP_FILE } from "@kenkaiiii/gg-engine/internal/core/feature-map-manifest.js";
import { checkoutRoot } from "@kenkaiiii/gg-engine/internal/core/shared-checkout-guard.js";
import { realpathNative, runBackgroundGit } from "@kenkaiiii/gg-engine/internal/utils/git.js";
import { copyLocalFiles, runUserGit, worktreePathFor } from "./git-branches.js";
import { mainCheckoutOf } from "./worktrees.js";

// Fix all's git: a run works on a branch of its own in a GG worktree of its own (the project's
// folder is never touched), commits each fix with the user's git (hooks run, never --no-verify),
// and undoes a failed fix by resetting to the run's own last commit. Every reset re-checks that
// it's still the run's branch and checkout.

const READ_TIMEOUT_MS = 10_000;
/** Hooks run on commit and can be slow. */
const COMMIT_TIMEOUT_MS = 10 * 60_000;

/** Never `--no-verify`: the repo's hooks are part of the checks. */
export const COMMIT_ARGS: readonly string[] = ["commit", "-F", "-"];

/** A guard refused: nothing was changed. `message` is safe to show the user. */
export class FixAllGuardError extends Error {
  override name = "FixAllGuardError";
}

const read = async (dir: string, args: readonly string[]): Promise<string> =>
  (await runBackgroundGit(args, { cwd: dir, timeoutMs: READ_TIMEOUT_MS })).stdout;

export async function currentBranch(dir: string): Promise<string | null> {
  try {
    return (await read(dir, ["symbolic-ref", "--quiet", "--short", "HEAD"])).trim() || null;
  } catch {
    return null;
  }
}

export async function headCommit(dir: string): Promise<string | null> {
  try {
    return (await read(dir, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])).trim() || null;
  } catch {
    return null;
  }
}

/** Whether `commit` is behind (or at) HEAD. */
export async function isAncestorOfHead(dir: string, commit: string): Promise<boolean> {
  try {
    await read(dir, ["merge-base", "--is-ancestor", commit, "HEAD"]);
    return true;
  } catch {
    return false;
  }
}

/** Repo-relative paths `git status` lists (tracked changes and untracked files; not ignored ones). */
export async function changedPaths(dir: string): Promise<string[]> {
  const out = await read(dir, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]);
  const parts = out.split("\0");
  const paths: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i] ?? "";
    if (entry.length < 4) continue;
    paths.push(entry.slice(3));
    // A rename or copy carries its old path as the next entry.
    if (entry[0] === "R" || entry[0] === "C") i++;
  }
  return paths;
}

const IN_PROGRESS: ReadonlyArray<readonly [string, string]> = [
  ["MERGE_HEAD", "a merge"],
  ["rebase-merge", "a rebase"],
  ["rebase-apply", "a rebase"],
  ["CHERRY_PICK_HEAD", "a cherry-pick"],
  ["REVERT_HEAD", "a revert"],
  ["BISECT_LOG", "a bisect"],
];

export interface Preflight {
  readonly root: string;
  readonly branch: string;
  readonly head: string;
}

/**
 * The checkout is safe to run in (clean, on a branch, no merge or rebase under way, and on
 * `opts.branch` when given), or a FixAllGuardError saying why not.
 */
export async function preflightTree(
  dir: string,
  opts: { branch?: string } = {},
): Promise<Preflight> {
  const root = await checkoutRoot(dir);
  if (!root) throw new FixAllGuardError("This folder isn't a Git repository.");
  const head = await headCommit(dir);
  if (!head) throw new FixAllGuardError("This repository has no commits yet.");
  const branch = await currentBranch(dir);
  if (!branch) {
    throw new FixAllGuardError(
      "This checkout isn't on a branch (detached HEAD). Switch to one first.",
    );
  }
  if (opts.branch && branch !== opts.branch) {
    throw new FixAllGuardError(
      `The run's folder is on ${branch}, not the run's branch ${opts.branch}. Nothing was changed.`,
    );
  }
  const gitDir = (await read(dir, ["rev-parse", "--absolute-git-dir"])).trim();
  for (const [name, what] of IN_PROGRESS) {
    if (existsSync(path.join(gitDir, name))) {
      throw new FixAllGuardError(`Git is in the middle of ${what}. Finish or abort it first.`);
    }
  }
  const changed = await changedPaths(dir);
  if (changed.length > 0) {
    throw new FixAllGuardError(
      `There ${changed.length === 1 ? "is 1 uncommitted file" : `are ${changed.length} uncommitted files`}. Commit or stash them first, so a fix that's undone can't take your work with it.`,
    );
  }
  return { root, branch, head };
}

/** What a run is keyed by: the repository's main folder, the same from any worktree of it. */
export async function repoKey(dir: string): Promise<string | null> {
  return (await mainCheckoutOf(dir)) ?? (await checkoutRoot(dir));
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** `gg/fix-all-20261202-1615`, with `-2`, `-3`… when taken. */
export function fixAllBranchName(now: Date, taken: ReadonlySet<string>): string {
  const base = `gg/fix-all-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
  return name;
}

async function localBranches(dir: string): Promise<Set<string>> {
  const out = await read(dir, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]);
  return new Set(out.split("\n").filter(Boolean));
}

/** A free branch name for a run started now. */
export async function proposeRunBranch(dir: string, now: Date): Promise<string> {
  return fixAllBranchName(now, await localBranches(dir).catch(() => new Set<string>()));
}

export interface RunWorktree {
  readonly branch: string;
  /** The commit the branch starts from (the folder's HEAD), before the map commit if any. */
  readonly base: string;
  /** The worktree's folder, symlinks resolved. */
  readonly path: string;
  /** Ignored local files copied in (`.env`, `.worktreeinclude`). */
  readonly copied: readonly string[];
  /** The folder's uncommitted feature map was committed on the run's branch. */
  readonly mapCommitted: boolean;
}

/**
 * The run's branch, at the folder's HEAD, checked out in a new worktree under `worktreesRoot`
 * with the user's git (hooks run). The folder itself is only read. A map file that's new or
 * changed there is carried over as a commit on the run's branch. Any failure removes what it made.
 */
export async function createRunWorktree(
  from: string,
  worktreesRoot: string,
  now: Date,
): Promise<RunWorktree> {
  const root = await checkoutRoot(from);
  if (!root) throw new FixAllGuardError("This folder isn't a Git repository.");
  const base = await headCommit(root);
  if (!base) throw new FixAllGuardError("This repository has no commits yet.");
  const branch = await proposeRunBranch(root, now);
  const target = await worktreePathFor(worktreesRoot, (await repoKey(root)) ?? root, branch);
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    await runUserGit(["worktree", "add", "-b", branch, target, base], root, {
      timeoutMs: COMMIT_TIMEOUT_MS,
    });
    const real = await realpathNative(target);
    const copied = await copyLocalFiles(root, real).catch(() => []);
    const mapCommitted = await carryMap(root, real);
    return { branch, base, path: real, copied, mapCommitted };
  } catch (error) {
    await discardRunWorktree(root, target, branch);
    throw error;
  }
}

/** Copy the folder's map in when it differs; commit it unless the project ignores it. */
async function carryMap(from: string, to: string): Promise<boolean> {
  const text = await fs.readFile(path.join(from, FEATURE_MAP_FILE)).catch(() => null);
  if (!text) return false;
  const dest = path.join(to, FEATURE_MAP_FILE);
  const have = await fs.readFile(dest).catch(() => null);
  if (have?.equals(text)) return false;
  await fs.writeFile(dest, text);
  const ignored = await read(to, ["check-ignore", "-q", "--", FEATURE_MAP_FILE]).then(
    () => true,
    () => false,
  );
  if (ignored) return false;
  await runUserGit(["add", "--", FEATURE_MAP_FILE], to);
  await runUserGit(COMMIT_ARGS, to, {
    input: "Add the feature map\n",
    timeoutMs: COMMIT_TIMEOUT_MS,
  });
  return true;
}

/**
 * Remove an ended run's worktree and branch when they hold nothing to review: a GG worktree (under
 * `worktreesRoot`, never the main folder), still on the run's branch at the commit it started from,
 * with no uncommitted changes (ignored files such as `node_modules` and `.env` don't count). False,
 * changing nothing, when any of that doesn't hold.
 */
export async function removeEmptyRunWorktree(
  run: { readonly root: string; readonly branch: string; readonly head: string },
  worktreesRoot: string,
): Promise<boolean> {
  const managed = await realpathNative(worktreesRoot).catch(() => path.resolve(worktreesRoot));
  const rel = path.relative(managed, run.root);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return false;
  const main = await mainCheckoutOf(run.root);
  if (!main || main === run.root) return false;
  if ((await currentBranch(run.root)) !== run.branch) return false;
  if ((await headCommit(run.root)) !== run.head) return false;
  if ((await changedPaths(run.root).catch(() => ["?"])).length > 0) return false;
  // No --force: git refuses itself if anything changed since.
  await runBackgroundGit(["worktree", "remove", run.root], {
    cwd: main,
    timeoutMs: COMMIT_TIMEOUT_MS,
  });
  const tip = await read(main, ["rev-parse", "--verify", "--quiet", `refs/heads/${run.branch}`])
    .then((out) => out.trim())
    .catch(() => "");
  if (tip === run.head) {
    await runBackgroundGit(["branch", "-D", run.branch], {
      cwd: main,
      timeoutMs: READ_TIMEOUT_MS,
    }).catch(() => {});
  }
  // The repo's group folder under worktreesRoot, once its last worktree is gone.
  await fs.rmdir(path.dirname(run.root)).catch(() => {});
  return true;
}

/** Remove a run's worktree and its branch (best effort): a launch that failed after making them. */
export async function discardRunWorktree(
  root: string,
  target: string,
  branch: string,
): Promise<void> {
  await runBackgroundGit(["worktree", "remove", "--force", target], {
    cwd: root,
    timeoutMs: COMMIT_TIMEOUT_MS,
  }).catch(() => {});
  await fs.rm(target, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
  await runBackgroundGit(["worktree", "prune"], { cwd: root, timeoutMs: READ_TIMEOUT_MS }).catch(
    () => {},
  );
  await runBackgroundGit(["branch", "-D", branch], {
    cwd: root,
    timeoutMs: READ_TIMEOUT_MS,
  }).catch(() => {});
}

async function requireBranch(dir: string, branch: string): Promise<void> {
  const now = await currentBranch(dir);
  if (now !== branch) {
    throw new FixAllGuardError(
      now
        ? `The checkout moved to ${now}, off the run's branch ${branch}. Nothing was reset.`
        : `The checkout left the run's branch ${branch} (detached HEAD). Nothing was reset.`,
    );
  }
}

/** Commit everything the fix changed on the run's branch; null when it changed nothing. */
export async function commitStep(
  dir: string,
  branch: string,
  message: string,
): Promise<string | null> {
  await requireBranch(dir, branch);
  if ((await changedPaths(dir)).length === 0) return null;
  await runUserGit(["add", "-A"], dir);
  await runUserGit(COMMIT_ARGS, dir, { input: message, timeoutMs: COMMIT_TIMEOUT_MS });
  return headCommit(dir);
}

export interface RollbackRequest {
  readonly dir: string;
  readonly branch: string;
  /** The commit to go back to. */
  readonly checkpoint: string;
  /** Commits a rollback may go back to: the branch base and the run's own commits. */
  readonly allowed: ReadonlySet<string>;
  /** How many other windows have this checkout open. */
  readonly othersOnCheckout: () => Promise<number>;
  /** Called with what will be discarded, before anything is. */
  readonly onDiscard?: (files: readonly string[]) => void | Promise<void>;
}

/** What a rollback to `checkpoint` would discard: uncommitted changes plus commits since it. */
export async function filesToDiscard(dir: string, checkpoint: string): Promise<string[]> {
  const changed = await changedPaths(dir);
  const committed = (await read(dir, ["diff", "--name-only", "-z", checkpoint, "HEAD"]))
    .split("\0")
    .filter(Boolean);
  return [...new Set([...changed, ...committed])].sort();
}

/**
 * Undo an unfinished fix: `reset --hard` to the run's checkpoint, then `clean -fd` (never `-x`,
 * so ignored files such as `.env` and `node_modules` stay). Returns the files it discarded.
 */
export async function rollbackTo(req: RollbackRequest): Promise<string[]> {
  const { dir, branch, checkpoint } = req;
  await requireBranch(dir, branch);
  if (!req.allowed.has(checkpoint)) {
    throw new FixAllGuardError("That commit isn't one this run made. Nothing was reset.");
  }
  if (!(await isAncestorOfHead(dir, checkpoint))) {
    throw new FixAllGuardError(
      "The run's last commit is no longer behind this branch's tip. Nothing was reset.",
    );
  }
  if ((await req.othersOnCheckout()) > 0) {
    throw new FixAllGuardError(
      "Another GG Coder window opened this checkout, so the run won't reset it. Nothing was reset.",
    );
  }
  const files = await filesToDiscard(dir, checkpoint);
  await req.onDiscard?.(files);
  await runUserGit(["reset", "--hard", "--quiet", checkpoint], dir);
  await runUserGit(["clean", "-fd", "--quiet"], dir);
  return files;
}
