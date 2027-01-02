import fs from "node:fs/promises";
import path from "node:path";
import type { TestImpactIndex } from "../core/test-impact.js";
import type { AgentTool } from "@kenkaiiii/gg-agent";
import { runBackgroundGit } from "../utils/git.js";
import { classifyVerificationCommand } from "../core/verification-evidence.js";
import { DIAGNOSTICS_QUEUED_NOTE } from "../core/lsp/manager.js";
import { isReadOnlyCommand } from "./read-only-bash.js";

/** Filesystem timestamps can trail the wall clock by a few milliseconds. */
const CLOCK_SLACK_MS = 20;
const GIT_TIMEOUT_MS = 2_000;
/** Paths named in the note; the callback always gets every file. */
const MAX_LISTED = 40;
/** A codemod over hundreds of files needs the project's checks, not one note per file. */
const MAX_DIAGNOSED = 8;
const MAX_DIAGNOSED_BYTES = 512 * 1024;

const NOTE_PREFIX = "[Files changed while this ran: ";
const NOTE_RE = /^\[Files changed while this ran: (.+)\]$/gm;
// A repo-controlled name must not be able to forge or break the note.
const UNLISTABLE = /[\p{Cc}\],]/u;

async function changedAt(file: string): Promise<number | null> {
  try {
    const stat = await fs.lstat(file);
    // ctime also moves on a rename or a copy that keeps the old mtime.
    return Math.max(stat.mtimeMs, stat.ctimeMs);
  } catch {
    return null;
  }
}

/** A deleted file leaves its trace on the nearest folder that still exists. */
async function deletedAt(file: string, root: string): Promise<number> {
  for (let dir = path.dirname(file); dir.startsWith(root); dir = path.dirname(dir)) {
    const at = await changedAt(dir);
    if (at !== null) return at;
    if (dir === path.dirname(dir)) break;
  }
  return 0;
}

/**
 * Uncommitted files under `cwd`'s git checkout touched since `since`, as
 * absolute paths. Empty outside git: ignored build output never counts, and
 * without git there is no telling it apart from source.
 */
export async function filesChangedSince(cwd: string, since: number): Promise<string[]> {
  try {
    // Git reports real paths; answer in the session's own spelling of `cwd`.
    const real = await fs.realpath(cwd);
    const options = { cwd: real, timeoutMs: GIT_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 };
    // Settled, not all: a git still running after this returns locks the folder on Windows.
    const [up, status] = await Promise.allSettled([
      runBackgroundGit(["rev-parse", "--show-cdup"], options),
      runBackgroundGit(["status", "--porcelain=v1", "-z", "-uall", "--no-renames"], options),
    ]);
    if (up.status === "rejected" || status.status === "rejected") return [];
    const root = path.resolve(real, up.value.stdout.trim());
    const files = status.value.stdout
      .split("\0")
      .filter((entry) => entry.length > 3 && !entry.endsWith("/"))
      .map((entry) => path.join(root, entry.slice(3)));
    const threshold = since - CLOCK_SLACK_MS;
    const touched = await Promise.all(
      files.map(
        async (file) => ((await changedAt(file)) ?? (await deletedAt(file, root))) >= threshold,
      ),
    );
    return files
      .filter((_, i) => touched[i])
      .map((file) => path.resolve(cwd, path.relative(real, file)))
      .sort();
  } catch {
    return [];
  }
}

function changesNote(cwd: string, files: readonly string[]): string {
  const names = files
    .map((file) => path.relative(cwd, file).split(path.sep).join("/"))
    .filter((name) => !UNLISTABLE.test(name));
  if (names.length === 0) return "";
  const more = names.length > MAX_LISTED ? `, +${names.length - MAX_LISTED} more` : "";
  return `${NOTE_PREFIX}${names.slice(0, MAX_LISTED).join(", ")}${more}]`;
}

/** The files a tracked `bash` result names, relative to the session's folder. */
export function shellChangedFiles(result: string): string[] {
  // The last one: the command's own output comes before GG's note.
  const note = [...result.matchAll(NOTE_RE)].at(-1)?.[1];
  return note ? note.split(", ").filter((name) => !/^\+\d+ more$/.test(name)) : [];
}

export interface ShellEditTracking {
  cwd: string;
  /** Extra workspace roots a command may also have written to. */
  getRoots?: () => readonly string[];
  posixShell: boolean;
  onShellEdits?: (files: readonly string[]) => void;
  /** The note `edit` and `write` append for the same file. */
  getDiagnostics?: (filePath: string, content: string) => Promise<string>;
  testImpact?: TestImpactIndex;
}

/**
 * Give files changed through `bash` what `edit` and `write` already give
 * theirs: diagnostics for the model, and a record for the host and reviewer.
 */
export function withShellEditTracking<T extends AgentTool>(
  bash: T,
  tracking: ShellEditTracking,
): T {
  const { cwd, getRoots, posixShell, onShellEdits, getDiagnostics } = tracking;

  const readChanged = async (file: string) => {
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > MAX_DIAGNOSED_BYTES) return;
      return { file, content: await fs.readFile(file, "utf-8") };
    } catch {
      return; // deleted, or gone again already
    }
  };

  const execute: AgentTool["execute"] = async (args, context) => {
    const { command, run_in_background: background } = args as {
      command: string;
      run_in_background?: boolean;
    };
    const check = classifyVerificationCommand(command, { posixShell });
    // Checks compare the workspace themselves; crediting them with a file the
    // user saved meanwhile would mark their own result stale.
    const untracked =
      background ||
      isReadOnlyCommand(command, { posixShell }) ||
      check.accepted ||
      check.snapshotEligible;
    const startedAt = Date.now();
    const result = await bash.execute(args, context);
    if (untracked) return result;
    const content = typeof result === "string" ? result : result.content;
    // "Error:" means a guard refused the command, so nothing ran.
    if (typeof content !== "string" || content.startsWith("Error:")) return result;

    const roots = [...new Set([cwd, ...(getRoots?.() ?? [])])];
    const found = await Promise.all(roots.map((root) => filesChangedSince(root, startedAt)));
    const files = [...new Set(found.flat())];
    if (files.length === 0) return result;
    onShellEdits?.(files);
    const changed =
      getDiagnostics || tracking.testImpact
        ? (await Promise.all(files.slice(0, MAX_DIAGNOSED).map(readChanged))).filter(
            (f) => f !== undefined,
          )
        : [];
    const notes = await Promise.all([
      ...changed.map(({ file, content }) => getDiagnostics?.(file, content).catch(() => "") ?? ""),
      tracking.testImpact?.noteAfterWrites(changed) ?? "",
    ]);
    // One "queued" line covers every file.
    const queued = notes.some((note) => note.includes(DIAGNOSTICS_QUEUED_NOTE));
    const tracked =
      `${content.trimEnd()}\n\n${changesNote(cwd, files)}` +
      notes.map((note) => note.replace(DIAGNOSTICS_QUEUED_NOTE, "")).join("") +
      (queued ? DIAGNOSTICS_QUEUED_NOTE : "");
    return typeof result === "string" ? tracked : { ...result, content: tracked };
  };
  return { ...bash, execute };
}
