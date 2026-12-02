import { existsSync } from "node:fs";
import path from "node:path";
import { checkoutRoot } from "@kenkaiiii/gg-engine/internal/core/shared-checkout-guard.js";
import { runBackgroundGit } from "@kenkaiiii/gg-engine/internal/utils/git.js";
import { runUserGit } from "./git-branches.js";

// Fix all's git: a run starts on a clean tree, works on a branch of its own, commits each fix
// with the user's git (hooks run, never --no-verify), and undoes a failed fix by resetting to the
// run's own last commit. Every reset re-checks that it's still the run's branch and checkout.

const READ_TIMEOUT_MS = 10_000;
/** Hooks run on commit and can be slow. */
const COMMIT_TIMEOUT_MS = 10 * 60_000;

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
  /** Uncommitted paths; always empty unless `allowDirty`. */
  readonly dirty: readonly string[];
}

/**
 * The checkout is safe to start a run in, or a FixAllGuardError saying why not. `allowDirty`
 * lets uncommitted changes through (a start commits them first); every other guard still holds.
 */
export async function preflightTree(
  dir: string,
  opts: { allowDirty?: boolean } = {},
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
  const gitDir = (await read(dir, ["rev-parse", "--absolute-git-dir"])).trim();
  for (const [name, what] of IN_PROGRESS) {
    if (existsSync(path.join(gitDir, name))) {
      throw new FixAllGuardError(`Git is in the middle of ${what}. Finish or abort it first.`);
    }
  }
  const changed = await changedPaths(dir);
  if (changed.length > 0 && !opts.allowDirty) {
    throw new FixAllGuardError(
      `There ${changed.length === 1 ? "is 1 uncommitted file" : `are ${changed.length} uncommitted files`}. Commit or stash them first, so a fix that's undone can't take your work with it.`,
    );
  }
  return { root, branch, head, dirty: changed };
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

/** Create the run's branch at HEAD and switch to it, in place. */
export async function createRunBranch(
  dir: string,
  now: Date,
): Promise<{ branch: string; base: string }> {
  const base = await headCommit(dir);
  if (!base) throw new FixAllGuardError("This repository has no commits yet.");
  const branch = await proposeRunBranch(dir, now);
  await runUserGit(["switch", "-c", branch], dir);
  return { branch, base };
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

/** Never `--no-verify`: the repo's hooks are part of the checks. */
export const COMMIT_ARGS: readonly string[] = ["commit", "-F", "-"];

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
