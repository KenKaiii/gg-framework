import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { encodeCwd } from "@kenkaiiii/gg-engine/internal/core/encode-cwd.js";
import {
  getGitDirtyFileCount,
  realpathNative,
  runBackgroundGit,
} from "@kenkaiiii/gg-engine/internal/utils/git.js";

/**
 * A project's git worktrees for Home (open, review, clean up) and the setup
 * command a new worktree runs. GG-made worktrees live under `~/.gg/worktrees`;
 * the user's own worktrees are listed too but never removed from here.
 */

const TIMEOUT_MS = 5_000;
/** `git worktree remove` deletes files; give a big checkout time. */
const REMOVE_TIMEOUT_MS = 60_000;

export interface WorktreeRow {
  path: string;
  /** Checked-out branch, or null when detached. */
  branch: string | null;
  /** Made by GG Coder (under ~/.gg/worktrees): removable from Home. */
  managed: boolean;
  /** The folder is gone (deleted outside git). */
  missing: boolean;
  /** Uncommitted changes in it. */
  dirty: number;
  /** Commits on its branch that the main folder's branch doesn't have. */
  ahead: number;
  /**
   * On a detached HEAD: commits no branch, tag or remote branch has. Removing
   * the worktree leaves them unreachable, so it asks first. 0 on a branch.
   */
  unreferenced: number;
}

export interface WorktreeList {
  /** The repository's main folder. */
  mainPath: string;
  /** The branch the main folder has checked out, or null when detached. */
  mainBranch: string | null;
  worktrees: WorktreeRow[];
}

async function git(args: readonly string[], cwd: string, timeoutMs = TIMEOUT_MS): Promise<string> {
  const { stdout } = await runBackgroundGit(args, { cwd, timeoutMs });
  return stdout;
}

// `native`: on Windows it expands 8.3 short names (RUNNER~1), so a path from git
// and one from Node compare equal.
const realOr = (p: string): Promise<string> =>
  // A deleted folder can't be resolved; `path.resolve` still normalises it
  // (git prints forward slashes on Windows).
  realpathNative(p).catch(() => path.resolve(p));

interface Porcelain {
  path: string;
  head: string | null;
  branch: string | null;
  bare: boolean;
  prunable: boolean;
}

export function parseWorktreePorcelain(text: string): Porcelain[] {
  const out: Porcelain[] = [];
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split("\n").filter(Boolean);
    const at = lines.find((l) => l.startsWith("worktree "));
    if (!at) continue;
    const head = lines.find((l) => l.startsWith("HEAD "))?.slice(5) ?? null;
    const ref = lines.find((l) => l.startsWith("branch "))?.slice(7) ?? null;
    out.push({
      path: at.slice(9),
      head,
      branch: ref?.startsWith("refs/heads/") ? ref.slice(11) : null,
      bare: lines.includes("bare"),
      prunable: lines.some((l) => l === "prunable" || l.startsWith("prunable ")),
    });
  }
  return out;
}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * The project a GG-made worktree belongs to, or null for any other folder. The
 * sidebar lists only these under their project, as the session lists do.
 */
export function ggWorktreeProject(
  cwd: string,
  worktreeOf: string | null,
  managedRoot: string,
): string | null {
  return worktreeOf && isInside(path.resolve(cwd), path.resolve(managedRoot)) ? worktreeOf : null;
}

/** The repository's main folder for any checkout of it (itself for the main one), or null. */
export async function mainCheckoutOf(dir: string): Promise<string | null> {
  try {
    const listed = parseWorktreePorcelain(await git(["worktree", "list", "--porcelain"], dir));
    const main = listed[0];
    return main && !main.bare ? await realOr(main.path) : null;
  } catch {
    return null;
  }
}

/** Every linked worktree of the repository `dir` belongs to, with its status. */
export async function listWorktrees(
  dir: string,
  managedRoot: string,
): Promise<WorktreeList | null> {
  let listed: Porcelain[];
  try {
    listed = parseWorktreePorcelain(await git(["worktree", "list", "--porcelain"], dir));
  } catch {
    return null;
  }
  const [main, ...linked] = listed;
  if (!main || main.bare) return null;
  const mainPath = await realOr(main.path);
  const mainBranch = main.branch;
  const base = mainBranch ?? main.head;
  const managedReal = await realOr(managedRoot);
  const worktrees = await Promise.all(
    linked.map(async (entry): Promise<WorktreeRow> => {
      const real = await realOr(entry.path);
      const missing = entry.prunable || !existsSync(real);
      let dirty = 0;
      let ahead = 0;
      let unreferenced = 0;
      if (!missing) {
        dirty = await getGitDirtyFileCount(real).catch(() => 0);
        if (base && entry.head) {
          const count = await git(
            ["rev-list", "--count", `${base}..${entry.head}`],
            mainPath,
          ).catch(() => "0");
          ahead = Number.parseInt(count.trim(), 10) || 0;
        }
        if (!entry.branch && entry.head) {
          // Unknown counts as at risk: never let a failed count allow a removal.
          const count = await git(
            ["rev-list", "--count", entry.head, "--not", "--branches", "--tags", "--remotes"],
            mainPath,
          ).catch(() => "1");
          unreferenced = Number.parseInt(count.trim(), 10) || 0;
        }
      }
      return {
        path: real,
        branch: entry.branch,
        managed: isInside(real, managedReal) || isInside(entry.path, managedRoot),
        missing,
        dirty,
        ahead,
        unreferenced,
      };
    }),
  );
  worktrees.sort((a, b) => (a.branch ?? a.path).localeCompare(b.branch ?? b.path));
  return { mainPath, mainBranch, worktrees };
}

/**
 * The GG-made worktrees of the repo at `dir`, by real path, with their branch:
 * what a project's session list needs, from one git call. {@link listWorktrees}
 * also counts each one's changes and commits, a few git calls per worktree.
 */
export async function managedWorktrees(
  dir: string,
  managedRoot: string,
): Promise<Array<{ path: string; branch: string | null }>> {
  let listed: Porcelain[];
  try {
    listed = parseWorktreePorcelain(await git(["worktree", "list", "--porcelain"], dir));
  } catch {
    return [];
  }
  const [main, ...linked] = listed;
  if (!main || main.bare) return [];
  const managedReal = await realOr(managedRoot);
  const rows = await Promise.all(
    linked.map(async (entry) => {
      const real = await realOr(entry.path);
      return isInside(real, managedReal) || isInside(entry.path, managedRoot)
        ? { path: real, branch: entry.branch }
        : null;
    }),
  );
  return rows.filter((r): r is { path: string; branch: string | null } => r !== null);
}

/** {@link managedWorktrees}, paths only. */
export async function managedWorktreePaths(dir: string, managedRoot: string): Promise<string[]> {
  return (await managedWorktrees(dir, managedRoot)).map((w) => w.path);
}

/**
 * Pure: listed sessions with the branch of the GG-made worktree each was saved
 * from (its file sits in that worktree's sessions folder), so the sidebar can
 * tell them from the project's own.
 */
export function withWorktreeBranches<T extends { path: string; branch?: string }>(
  sessions: readonly T[],
  worktrees: ReadonlyArray<{ path: string; branch: string | null }>,
  sessionsDir: string,
): T[] {
  const byDir = new Map<string, string>();
  for (const w of worktrees)
    if (w.branch) byDir.set(path.join(sessionsDir, encodeCwd(w.path)), w.branch);
  if (byDir.size === 0) return [...sessions];
  return sessions.map((s) => {
    const branch = byDir.get(path.dirname(s.path));
    return branch ? { ...s, branch } : s;
  });
}

/** A removal git or the safety checks refused; `message` is safe to show. */
export class WorktreeRemoveError extends Error {
  override name = "WorktreeRemoveError";
  constructor(
    message: string,
    /** Uncommitted changes that removing would lose (confirm with `force`). */
    readonly dirty = 0,
    /** Detached commits no branch has that removing would lose (confirm with `force`). */
    readonly unreferenced = 0,
  ) {
    super(message);
  }
}

/**
 * Remove a GG-made worktree's folder. The branch and its commits stay. Refuses
 * the user's own worktrees, one with uncommitted changes or (on a detached
 * HEAD) commits no branch has unless `force`, one a window is open in
 * (`openWindows`), and one whose setup is still running (`setupRunning`): it
 * holds files open there, and Windows can't delete those (EBUSY).
 */
export async function removeWorktree(options: {
  dir: string;
  target: string;
  managedRoot: string;
  force: boolean;
  openWindows: number;
  setupRunning?: boolean;
}): Promise<void> {
  const list = await listWorktrees(options.dir, options.managedRoot);
  const target = await realOr(options.target);
  const row = list?.worktrees.find((w) => w.path === target);
  if (!list || !row) throw new WorktreeRemoveError("That folder isn't a worktree of this project.");
  if (!row.managed) {
    throw new WorktreeRemoveError("Only worktrees GG Coder made can be removed here.");
  }
  if (options.openWindows > 0) {
    throw new WorktreeRemoveError("A window is open in this worktree. Close it first.");
  }
  if (options.setupRunning) {
    throw new WorktreeRemoveError(
      "This worktree's setup is still running. Try again once it has finished.",
    );
  }
  if (row.missing) {
    await git(["worktree", "prune"], list.mainPath);
    return;
  }
  if (row.dirty > 0 && !options.force) {
    throw new WorktreeRemoveError(
      `It has ${row.dirty} uncommitted ${row.dirty === 1 ? "change" : "changes"}.`,
      row.dirty,
    );
  }
  if (row.unreferenced > 0 && !options.force) {
    throw new WorktreeRemoveError(
      `It's on a detached HEAD with ${row.unreferenced} ${
        row.unreferenced === 1 ? "commit" : "commits"
      } no branch has.`,
      0,
      row.unreferenced,
    );
  }
  try {
    await git(
      ["worktree", "remove", ...(options.force ? ["--force"] : []), target],
      list.mainPath,
      REMOVE_TIMEOUT_MS,
    );
  } catch (error) {
    const detail = String((error as { stderr?: unknown }).stderr ?? (error as Error).message);
    throw new WorktreeRemoveError(detail.trim().split("\n").slice(-3).join("\n") || "git failed");
  }
  // `<repo>-<hash>/` holds only this project's worktrees; drop it once empty.
  await fs.rmdir(path.dirname(target)).catch(() => {});
}

// ── Idle worktrees ───────────────────────────────────────────────────────────

/** A GG-made worktree nobody has touched for this long is removed at launch. */
export const IDLE_WORKTREE_DAYS = 14;

/** When git last wrote the worktree's index (any checkout, add, commit or status refresh). */
async function lastTouched(worktree: string): Promise<number | null> {
  try {
    const gitDir = (await git(["rev-parse", "--absolute-git-dir"], worktree)).trim();
    return (await fs.stat(path.join(gitDir, "index"))).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * Remove GG-made worktrees under `managedRoot` untouched for 14 days. Each
 * goes through `removeWorktree` without force, so one with uncommitted
 * changes, commits no branch has, an open window or a running setup stays,
 * as does the root of a Fix all run in progress. The branch and its commits
 * stay, so the worktree can be added again.
 */
export async function pruneIdleWorktrees(options: {
  managedRoot: string;
  openWindowsIn: (root: string) => Promise<number>;
  setupRunningIn: (worktree: string) => Promise<boolean>;
  /** Checkout roots a Fix all run is working in or waiting on. */
  busyRoots: readonly string[];
  idleDays?: number;
  now?: number;
}): Promise<{ removed: string[]; kept: Array<{ path: string; reason: string }> }> {
  const now = options.now ?? Date.now();
  const cutoff = now - (options.idleDays ?? IDLE_WORKTREE_DAYS) * 86_400_000;
  const busy = new Set(await Promise.all(options.busyRoots.map(realOr)));
  const removed: string[] = [];
  const kept: Array<{ path: string; reason: string }> = [];
  const repos = await fs.readdir(options.managedRoot, { withFileTypes: true }).catch(() => []);
  for (const repo of repos) {
    if (!repo.isDirectory()) continue;
    const repoDir = path.join(options.managedRoot, repo.name);
    const names = await fs.readdir(repoDir, { withFileTypes: true }).catch(() => []);
    for (const entry of names) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(repoDir, entry.name);
      if (!existsSync(path.join(candidate, ".git"))) continue;
      const touched = await lastTouched(candidate);
      if (touched === null || touched >= cutoff) continue;
      const real = await realOr(candidate);
      if (busy.has(real)) {
        kept.push({ path: real, reason: "A Fix all run is using it." });
        continue;
      }
      const main = await mainCheckoutOf(real);
      if (!main) continue;
      try {
        const openWindows = await options.openWindowsIn(real);
        await removeWorktree({
          dir: main,
          target: real,
          managedRoot: options.managedRoot,
          force: false,
          openWindows,
          setupRunning: openWindows === 0 && (await options.setupRunningIn(real)),
        });
        removed.push(real);
      } catch (error) {
        kept.push({ path: real, reason: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  return { removed, kept };
}

// ── Setup command ────────────────────────────────────────────────────────────

/**
 * Whether the process tree a setup started as `pid` still runs. A background
 * task leads its own process group on POSIX, so the group answers for the
 * install's children too; on Windows the stop kills the whole tree.
 */
export function processTreeRunning(pid: number): boolean {
  if (pid <= 0) return false;
  const probe = (target: number): boolean => {
    try {
      process.kill(target, 0);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "EPERM";
    }
  };
  return (process.platform !== "win32" && probe(-pid)) || probe(pid);
}

/**
 * The setup processes new worktrees run, daemon-wide (the window that started
 * one may already be closed, its setup still stopping), so removing a worktree
 * can wait for its setup to let go of the folder.
 */
export class WorktreeSetups {
  private readonly pids = new Map<string, number>();

  async started(worktree: string, pid: number): Promise<void> {
    this.pids.set(await realOr(worktree), pid);
  }

  /**
   * Wait up to `timeoutMs` for the setup running in `worktree` to exit. True
   * when it still runs after that; false when it finished or there is none.
   */
  async stillRunning(worktree: string, timeoutMs = 10_000, pollMs = 100): Promise<boolean> {
    const key = await realOr(worktree);
    const pid = this.pids.get(key);
    if (pid === undefined) return false;
    const deadline = Date.now() + timeoutMs;
    while (processTreeRunning(pid)) {
      if (Date.now() >= deadline) return true;
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
    this.pids.delete(key);
    return false;
  }
}

export interface SetupCommand {
  command: string;
  /** Where it came from, for the agent and the picker ("pnpm-lock.yaml"). */
  source: string;
}

/** Install commands by lockfile, first match wins (reproducible installs only). */
const LOCKFILE_SETUP: readonly (readonly [string, string])[] = [
  ["pnpm-lock.yaml", "pnpm install --frozen-lockfile --prefer-offline"],
  ["bun.lock", "bun install --frozen-lockfile"],
  ["bun.lockb", "bun install --frozen-lockfile"],
  ["package-lock.json", "npm ci --prefer-offline --no-audit --no-fund"],
  ["yarn.lock", "yarn install"],
  ["uv.lock", "uv sync --frozen"],
];

export const WORKTREE_CONFIG = path.join(".gg", "worktree.json");

/**
 * What a new worktree at `root` runs once to become runnable: `setup` from the
 * project's `.gg/worktree.json` (an empty string or `false` turns it off),
 * else the install command for its lockfile, else nothing.
 */
export async function resolveSetupCommand(root: string): Promise<SetupCommand | null> {
  const configPath = path.join(root, WORKTREE_CONFIG);
  const raw = await fs.readFile(configPath, "utf8").catch(() => null);
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw) as { setup?: unknown };
      if (parsed.setup === false || parsed.setup === "") return null;
      if (typeof parsed.setup === "string" && parsed.setup.trim()) {
        return { command: parsed.setup.trim(), source: WORKTREE_CONFIG };
      }
    } catch {
      // Malformed config: fall back to the lockfile rather than run nothing.
    }
  }
  return lockfileSetup(root);
}

/** The install command for the lockfile in `dir`, or null when it has none. */
export function lockfileSetup(dir: string): SetupCommand | null {
  for (const [lockfile, command] of LOCKFILE_SETUP) {
    if (existsSync(path.join(dir, lockfile))) return { command, source: lockfile };
  }
  return null;
}

/** The agent's note about its new worktree's setup. */
export function setupNote(setup: SetupCommand | null, taskId: string | null): string {
  if (setup && taskId) {
    return (
      `Setup for this new worktree is running: \`${setup.command}\` (from ${setup.source}), as ` +
      `background task ${taskId}. Wait for it to finish (task_output) before running builds or tests.`
    );
  }
  if (setup) {
    return `This new worktree's setup (\`${setup.command}\`) could not start; run it before building or testing.`;
  }
  return (
    "This new worktree has no dependencies installed and no setup command was found (a project " +
    `can set one in ${WORKTREE_CONFIG} as {"setup": "<command>"}). Install them before running ` +
    "builds or tests."
  );
}
