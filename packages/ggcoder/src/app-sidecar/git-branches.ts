import { execFile } from "node:child_process";
import crypto from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { CheckoutRecord } from "@kenkaiiii/gg-engine/internal/core/checkout-record.js";
import {
  realpathNative,
  resolveGitBinary,
  runBackgroundGit,
} from "@kenkaiiii/gg-engine/internal/utils/git.js";

/**
 * The Git panel's branch picker: list local branches, and switch this window
 * to one. A checkout has one branch, so when other windows share this folder a
 * switch would move them too; instead this window gets its own worktree for
 * the branch (the pattern Claude Code, Codex and Conductor use for parallel
 * sessions). Nothing here assumes a branch name like `main`.
 */

const READ_TIMEOUT_MS = 5_000;
/** `git switch` / `git worktree add` check out files and run the repo's hooks. */
const WRITE_TIMEOUT_MS = 120_000;
const MAX_BRANCHES = 200;
/** Ignored local files bigger than this are not copied into a new worktree. */
const MAX_COPY_BYTES = 5 * 1024 * 1024;

export interface BranchRow {
  name: string;
  current: boolean;
  /** Another worktree that has this branch checked out, or null. */
  worktree: string | null;
  /** Last commit time, Unix seconds. */
  updatedAt: number;
}

export interface BranchList {
  current: string | null;
  branches: BranchRow[];
}

export type SwitchOutcome =
  | { kind: "unchanged"; branch: string }
  | { kind: "switched"; branch: string; previous: string | null }
  | { kind: "moved"; branch: string; path: string; created: boolean; copied: string[] };

/** A switch git refused; `message` is safe to show the user. */
export class BranchSwitchError extends Error {
  override name = "BranchSwitchError";
}

async function realRoot(dir: string): Promise<string> {
  const { stdout } = await runBackgroundGit(["rev-parse", "--show-toplevel"], {
    cwd: dir,
    timeoutMs: READ_TIMEOUT_MS,
  });
  return realpathNative(stdout.trim());
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };
function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  return promise.then(
    (value) => ({ ok: true, value }),
    (error: unknown) => ({ ok: false, error }),
  );
}
function unwrap<T>(settled: Settled<T>): T {
  if (!settled.ok) throw settled.error;
  return settled.value;
}

async function currentBranch(dir: string): Promise<string | null> {
  try {
    const { stdout } = await runBackgroundGit(["symbolic-ref", "--quiet", "--short", "HEAD"], {
      cwd: dir,
      timeoutMs: READ_TIMEOUT_MS,
    });
    return stdout.trim() || null;
  } catch {
    return null; // detached HEAD
  }
}

/** Local branches, most recently committed first; `limit: null` lists all. */
export async function listBranches(
  dir: string,
  limit: number | null = MAX_BRANCHES,
  include?: string | null,
): Promise<BranchList> {
  const root = await realRoot(dir);
  const current = await currentBranch(dir);
  const refs = async (ref: string, count: number | null) => {
    const { stdout } = await runBackgroundGit(
      [
        "for-each-ref",
        "--sort=-committerdate",
        ...(count === null ? [] : [`--count=${count}`]),
        "--format=%(refname:lstrip=2)%00%(committerdate:unix)%00%(worktreepath)",
        ref,
      ],
      { cwd: dir, timeoutMs: READ_TIMEOUT_MS },
    );
    return stdout.split("\n").filter(Boolean);
  };
  const lines = await refs("refs/heads", limit);
  if (include && lines.length === limit && !lines.some((line) => line.startsWith(`${include}\0`))) {
    // An older default branch still needs to be reachable from the merged-PR suggestion.
    const [extra] = await refs(`refs/heads/${include}`, 1);
    if (extra?.startsWith(`${include}\0`)) lines.push(extra);
  }
  const branches: BranchRow[] = [];
  for (const line of lines) {
    if (!line) continue;
    const [name = "", time = "0", tree = ""] = line.split("\0");
    if (!name) continue;
    const elsewhere = tree ? await realpathNative(tree).catch(() => path.resolve(tree)) : "";
    branches.push({
      name,
      current: name === current,
      worktree: elsewhere && elsewhere !== root ? elsewhere : null,
      updatedAt: Number(time) || 0,
    });
  }
  return { current, branches };
}

/** A git command the user ran (through GG) failed; `message` is git's last lines. */
export class UserGitError extends Error {
  override name = "UserGitError";
}

export interface UserGitOptions {
  /** Written to stdin, which is then closed. */
  input?: string;
  /** Extra environment on top of `process.env`. */
  env?: Readonly<Record<string, string>>;
  timeoutMs?: number;
}

/**
 * Run git as the user would (hooks and LFS filters apply): this is their own
 * action. Still the resolved binary, never a `git.exe` planted in the repo root
 * (Windows searches the cwd first), and no console window.
 */
export function runUserGit(
  args: readonly string[],
  cwd: string,
  opts: UserGitOptions = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      resolveGitBinary(),
      [...args],
      {
        cwd,
        timeout: opts.timeoutMs ?? WRITE_TIMEOUT_MS,
        maxBuffer: 8 * 1024 * 1024,
        env: opts.env ? { ...process.env, ...opts.env } : process.env,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        const detail = (stderr || stdout || error.message).trim().split("\n").slice(-6).join("\n");
        reject(new UserGitError(detail || "git failed"));
      },
    );
    if (opts.input !== undefined && child.stdin) {
      child.stdin.on("error", () => {
        // git exited before reading all input; the exit callback reports it.
      });
      child.stdin.end(opts.input);
    }
  });
}

async function userGit(args: readonly string[], cwd: string): Promise<string> {
  try {
    return await runUserGit(args, cwd);
  } catch (error) {
    throw error instanceof UserGitError ? new BranchSwitchError(error.message) : error;
  }
}

async function validBranchName(dir: string, name: string): Promise<boolean> {
  if (!name || name.startsWith("-")) return false;
  try {
    await runBackgroundGit(["check-ref-format", "--branch", name], {
      cwd: dir,
      timeoutMs: READ_TIMEOUT_MS,
    });
    return true;
  } catch {
    return false;
  }
}

/** `~/.gg/worktrees/<repo>-<hash>/<branch>`, outside the repo, never an existing path. */
export async function worktreePathFor(
  worktreesRoot: string,
  repoRoot: string,
  branch: string,
): Promise<string> {
  const hash = crypto.createHash("sha256").update(repoRoot).digest("hex").slice(0, 8);
  const folder = branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+/, "") || "branch";
  const base = path.join(worktreesRoot, `${path.basename(repoRoot)}-${hash}`, folder);
  let candidate = base;
  for (let n = 2; existsSync(candidate); n++) candidate = `${base}-${n}`;
  return candidate;
}

/**
 * Copy the ignored local files a fresh checkout lacks (a worktree only gets
 * tracked files): those listed in `.worktreeinclude` (gitignore syntax, the
 * Claude Code / Conductor convention), else `.env` and `.env.*` at the root.
 * Only files git ignores are copied; dependencies are not.
 */
export async function copyLocalFiles(fromRoot: string, toRoot: string): Promise<string[]> {
  let candidates: string[];
  if (existsSync(path.join(fromRoot, ".worktreeinclude"))) {
    const { stdout } = await runBackgroundGit(
      ["ls-files", "--others", "--ignored", "--exclude-from=.worktreeinclude", "-z"],
      { cwd: fromRoot, timeoutMs: READ_TIMEOUT_MS },
    );
    candidates = stdout.split("\0").filter(Boolean);
  } else {
    candidates = (await fs.readdir(fromRoot)).filter((n) => /^\.env(\..+)?$/.test(n));
  }
  if (candidates.length === 0) return [];
  let ignored: Set<string>;
  try {
    const { stdout } = await runBackgroundGit(["check-ignore", "--stdin", "-z"], {
      cwd: fromRoot,
      timeoutMs: READ_TIMEOUT_MS,
      input: `${candidates.join("\0")}\0`,
    });
    ignored = new Set(stdout.split("\0").filter(Boolean));
  } catch {
    return []; // exit 1: none of them is ignored
  }
  const copied: string[] = [];
  for (const rel of candidates.sort()) {
    if (!ignored.has(rel)) continue;
    const from = path.join(fromRoot, rel);
    const stat = await fs.lstat(from).catch(() => null);
    if (!stat?.isFile() || stat.size > MAX_COPY_BYTES) continue;
    const to = path.join(toRoot, rel);
    if (existsSync(to)) continue;
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.copyFile(from, to);
    copied.push(rel);
  }
  return copied;
}

export interface SwitchRequest {
  /** The checkout this window works in. */
  dir: string;
  branch: string;
  /** Create `branch` from the current commit. */
  create: boolean;
  /** Other windows share this checkout: never switch it, use a worktree. */
  isolate: boolean;
  expectedWorktree?: boolean;
  /** Where new worktrees go (`~/.gg/worktrees`). */
  worktreesRoot: string;
}

/**
 * Put this window on `branch`. In place when nobody else uses the checkout;
 * otherwise in the worktree that already has the branch, or a new one.
 */
export async function switchBranch(req: SwitchRequest): Promise<SwitchOutcome> {
  const branch = req.branch.trim();
  if (!(await validBranchName(req.dir, branch))) {
    throw new BranchSwitchError(`“${branch}” isn't a valid branch name.`);
  }
  const root = await realRoot(req.dir);
  const { current, branches } = await listBranches(req.dir, null);
  const existing = branches.find((b) => b.name === branch);
  if (req.create && existing) throw new BranchSwitchError(`Branch “${branch}” already exists.`);
  if (!req.create && !existing) throw new BranchSwitchError(`Branch “${branch}” doesn't exist.`);
  if (branch === current) return { kind: "unchanged", branch };

  // Checked out in another worktree: git won't switch to it here; go there.
  if (existing?.worktree && existsSync(existing.worktree)) {
    if (req.expectedWorktree === false) {
      throw new BranchSwitchError(
        `“${branch}” is now open in another worktree. Reopen Branches to review the switch.`,
      );
    }
    return { kind: "moved", branch, path: existing.worktree, created: false, copied: [] };
  }

  if (req.expectedWorktree) {
    throw new BranchSwitchError(
      `The worktree for “${branch}” is no longer available. Reopen Branches to choose another.`,
    );
  }

  if (!req.isolate) {
    await userGit(req.create ? ["switch", "-c", branch] : ["switch", branch], root);
    return { kind: "switched", branch, previous: current };
  }

  const target = await worktreePathFor(req.worktreesRoot, root, branch);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await userGit(
    req.create
      ? ["worktree", "add", "-b", branch, target, "HEAD"]
      : ["worktree", "add", target, branch],
    root,
  );
  const real = await realpathNative(target);
  const copied = await copyLocalFiles(root, real).catch(() => []);
  return { kind: "moved", branch, path: real, created: true, copied };
}

async function commonGitDir(dir: string): Promise<string | null> {
  try {
    const { stdout } = await runBackgroundGit(
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { cwd: dir, timeoutMs: READ_TIMEOUT_MS },
    );
    return await realpathNative(stdout.trim());
  } catch {
    return null;
  }
}

export interface ResumeCheckout {
  /** Where the resumed conversation should work. */
  cwd: string;
  /** What to tell its agent, or null when nothing changed for it. */
  note: string | null;
  /** What to show the user in the chat, or null (see `noteCheckout`). */
  notice?: string | null;
}

/**
 * Where a resumed conversation should open so it is back on the branch it
 * recorded (`record`), given the folder the window asked for: the folder, or
 * the worktree that has the branch checked out. Reopening a conversation never
 * writes to git: it switches no folder (other windows may use it) and creates
 * no worktree, since that runs the repo's hooks and a new worktree's setup
 * (an install) without the user asking. A branch checked out nowhere opens in
 * the folder, and the user is told to pick it in the Git panel, which makes its
 * worktree. A record from another repository is ignored.
 */
export async function resolveResumeCheckout(
  requestedCwd: string,
  record: CheckoutRecord,
): Promise<ResumeCheckout> {
  const unchanged: ResumeCheckout = { cwd: requestedCwd, note: null };
  // Every read below is independent: run them in one round instead of five in
  // a row (each is a git process). A failed root only throws where it's used.
  const recordedExists = existsSync(record.cwd);
  const sameDir = path.resolve(record.cwd) === path.resolve(requestedCwd);
  const commonP = commonGitDir(requestedCwd);
  const rootP = settle(realRoot(requestedCwd));
  const [common, requestedRootR, recordedCommon, recordedBranch, recordedRootR] = await Promise.all(
    [
      commonP,
      rootP,
      recordedExists ? (sameDir ? commonP : commonGitDir(record.cwd)) : null,
      recordedExists ? currentBranch(record.cwd) : null,
      recordedExists ? (sameDir ? rootP : settle(realRoot(record.cwd))) : null,
    ],
  );
  if (!common) return unchanged;
  const requestedRoot = unwrap(requestedRootR);

  // The conversation was in another repository: nothing here to restore.
  if (recordedCommon && recordedCommon !== common) return unchanged;
  // Still where it was, on its branch: go back there.
  if (recordedCommon && recordedRootR && recordedBranch === record.branch) {
    const recordedRoot = unwrap(recordedRootR);
    return recordedRoot === requestedRoot ? unchanged : { cwd: recordedRoot, note: null };
  }

  const { current, branches } = await listBranches(requestedCwd, null);
  const row = branches.find((b) => b.name === record.branch);
  if (!row) {
    return {
      cwd: requestedCwd,
      notice: `Branch ${record.branch} no longer exists, so this conversation opened on ${current ?? "the folder's current commit"}.`,
      note:
        `This conversation was on branch \`${record.branch}\`, which no longer exists. It ` +
        `reopened in ${requestedRoot}${current ? ` on \`${current}\`` : ""}; check git status ` +
        "before relying on earlier file contents.",
    };
  }
  if (row.current) return unchanged;
  if (row.worktree && existsSync(row.worktree)) {
    return {
      cwd: row.worktree,
      notice: `Opened on branch ${record.branch}, where it's checked out: ${row.worktree}.`,
      note: `This conversation's branch \`${record.branch}\` is checked out in ${row.worktree}; it reopened there.`,
    };
  }
  const now = current ?? "another commit";
  return {
    cwd: requestedCwd,
    notice:
      `This conversation was on branch ${record.branch}, but the project folder is on ${now} now. ` +
      `To continue on ${record.branch}, pick it in the Git panel's Branches tab.`,
    note:
      `This conversation was on branch \`${record.branch}\`, which isn't checked out anywhere now. ` +
      `It reopened in ${requestedRoot}${current ? ` on \`${current}\`` : ""}, so files may differ ` +
      `from what you saw earlier; check git status before relying on them. The user can open ` +
      `\`${record.branch}\` from the Git panel.`,
  };
}

/** What the agent is told after its window moved into a worktree. */
export function worktreeMoveNote(from: string, outcome: Extract<SwitchOutcome, { kind: "moved" }>) {
  const copied =
    outcome.copied.length > 0 ? ` Copied ignored local files: ${outcome.copied.join(", ")}.` : "";
  return (
    `The user switched this window to branch \`${outcome.branch}\` in its own git worktree at ` +
    `${outcome.path}, so it no longer shares ${from} with other windows. Work only in ` +
    `${outcome.path} from now on: files and paths you saw under ${from} earlier now live under ` +
    `${outcome.path}, and other windows may still be changing ${from}.${copied}`
  );
}
