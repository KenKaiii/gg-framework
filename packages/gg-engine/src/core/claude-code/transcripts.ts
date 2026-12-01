import fs from "node:fs/promises";
import path from "node:path";
import { log } from "@kenkaiiii/gg-core";

/**
 * Claude Code keeps its own copy of every chat it ran, as
 * `<config>/projects/<cwd slug>/<session id>.jsonl`. GG's session file is the
 * source of truth, so a copy nobody has touched for this long is only disk use:
 * its cache expired long ago and the chat re-seeds from GG's history.
 */
export const CLAUDE_CODE_TRANSCRIPT_RETENTION_DAYS = 7;

const TRANSCRIPT_EXTENSION = ".jsonl";
/** A session's own folder beside its transcript (`tool-results/`, sub-agent logs) is named by its id. */
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A long-running app re-runs retention this often, not just once at start. */
export const CLAUDE_CODE_PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const heldSessionIds = new Map<string, number>();
const lastPrunedAt = new Map<string, number>();

/** Keep this session's transcript out of the retention pass until released. */
export function holdClaudeCodeTranscript(sessionId: string): () => void {
  heldSessionIds.set(sessionId, (heldSessionIds.get(sessionId) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const holders = (heldSessionIds.get(sessionId) ?? 1) - 1;
    if (holders > 0) heldSessionIds.set(sessionId, holders);
    else heldSessionIds.delete(sessionId);
  };
}

/** Real sub-directories only: a symlink is never followed out of `projects`. */
async function projectDirs(configDir: string): Promise<string[]> {
  const root = path.join(configDir, "projects");
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(root, entry.name));
}

/** Whether Claude Code still has the transcript a resume of `sessionId` needs. */
export async function claudeCodeTranscriptExists(
  configDir: string,
  sessionId: string,
): Promise<boolean> {
  if (!sessionId || path.basename(sessionId) !== sessionId) return false;
  for (const dir of await projectDirs(configDir)) {
    const found = await fs
      .stat(path.join(dir, `${sessionId}${TRANSCRIPT_EXTENSION}`))
      .then((stat) => stat.isFile())
      .catch(() => false);
    if (found) return true;
  }
  return false;
}

export interface ClaudeCodeTranscriptPruneResult {
  /** Transcripts past the age limit, counted before anything is deleted. */
  staleFiles: number;
  deletedFiles: number;
  /** Session folders (tool results) removed with their transcript, or left behind by one already gone. */
  deletedFolders: number;
  freedBytes: number;
}

/**
 * Newest file mtime and total size under `dir`, never following a symlink out
 * of it. Folder mtimes move when anything is added or removed, so they count
 * only for a folder with no files at all.
 */
async function folderAge(dir: string): Promise<{ newestMs: number; bytes: number } | null> {
  const self = await fs.lstat(dir).catch(() => null);
  if (!self?.isDirectory()) return null;
  let newestMs = Number.NEGATIVE_INFINITY;
  let bytes = 0;
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const inner = await folderAge(target);
      if (!inner) continue;
      newestMs = Math.max(newestMs, inner.newestMs);
      bytes += inner.bytes;
      continue;
    }
    const stat = await fs.lstat(target).catch(() => null);
    if (!stat) continue;
    newestMs = Math.max(newestMs, stat.mtimeMs);
    bytes += stat.size;
  }
  return { newestMs: Number.isFinite(newestMs) ? newestMs : self.mtimeMs, bytes };
}

/**
 * Delete transcripts not modified for `maxAgeDays`, with the session's own
 * folder beside each (`<id>/tool-results`: screenshots, long tool output).
 * A session folder whose transcript is already gone goes once nothing in it
 * is newer than the cutoff. Only entries directly inside a project directory
 * are considered, symlinks are never followed, and sessions held by this
 * process are skipped.
 */
export async function pruneClaudeCodeTranscripts(options: {
  configDir: string;
  maxAgeDays?: number;
  now?: number;
}): Promise<ClaudeCodeTranscriptPruneResult> {
  const maxAgeDays = options.maxAgeDays ?? CLAUDE_CODE_TRANSCRIPT_RETENTION_DAYS;
  const result: ClaudeCodeTranscriptPruneResult = {
    staleFiles: 0,
    deletedFiles: 0,
    deletedFolders: 0,
    freedBytes: 0,
  };
  if (maxAgeDays <= 0) return result;
  const cutoffMs = (options.now ?? Date.now()) - maxAgeDays * 86_400_000;
  const isStale = async (file: string): Promise<number | null> => {
    const stat = await fs.lstat(file).catch(() => null);
    return stat?.isFile() && stat.mtimeMs < cutoffMs ? stat.size : null;
  };
  const removeFolder = async (dir: string): Promise<void> => {
    const age = await folderAge(dir);
    if (!age || age.newestMs >= cutoffMs) return;
    if (heldSessionIds.has(path.basename(dir))) return;
    try {
      await fs.rm(dir, { recursive: true });
      result.deletedFolders += 1;
      result.freedBytes += age.bytes;
    } catch {
      // Raced or locked (Windows): the next pass tries again.
    }
  };

  const stale: string[] = [];
  const orphanFolders: string[] = [];
  for (const dir of await projectDirs(options.configDir)) {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    const transcripts = new Set(
      entries
        .filter((entry) => entry.isFile() && entry.name.endsWith(TRANSCRIPT_EXTENSION))
        .map((entry) => entry.name.slice(0, -TRANSCRIPT_EXTENSION.length)),
    );
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SESSION_ID.test(entry.name) && !transcripts.has(entry.name)) {
          if (!heldSessionIds.has(entry.name)) orphanFolders.push(path.join(dir, entry.name));
        }
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(TRANSCRIPT_EXTENSION)) continue;
      if (heldSessionIds.has(entry.name.slice(0, -TRANSCRIPT_EXTENSION.length))) continue;
      const file = path.join(dir, entry.name);
      if ((await isStale(file)) !== null) stale.push(file);
    }
  }
  result.staleFiles = stale.length;

  for (const file of stale) {
    // Judged again right before the delete: a chat resumed since the count is in use.
    const size = await isStale(file);
    const id = path.basename(file, TRANSCRIPT_EXTENSION);
    if (size === null || heldSessionIds.has(id)) continue;
    try {
      await fs.unlink(file);
      result.deletedFiles += 1;
      result.freedBytes += size;
    } catch {
      // Raced or locked (Windows): the next daemon start tries again.
      continue;
    }
    await removeFolder(path.join(path.dirname(file), id));
  }
  for (const dir of orphanFolders) await removeFolder(dir);
  return result;
}

/**
 * The retention pass for a running app: at most once a day per config
 * directory, so a daemon left open for weeks keeps pruning. Never throws.
 */
export async function pruneClaudeCodeTranscriptsDaily(
  configDir: string,
  now = Date.now(),
): Promise<void> {
  const key = path.resolve(configDir);
  const last = lastPrunedAt.get(key);
  if (last !== undefined && now - last < CLAUDE_CODE_PRUNE_INTERVAL_MS) return;
  lastPrunedAt.set(key, now);
  try {
    const result = await pruneClaudeCodeTranscripts({ configDir, now });
    if (result.deletedFiles === 0 && result.deletedFolders === 0) return;
    log("INFO", "claude-code", "Old transcripts removed", {
      staleFiles: String(result.staleFiles),
      deletedFiles: String(result.deletedFiles),
      deletedFolders: String(result.deletedFolders),
      freedMB: (result.freedBytes / 1024 / 1024).toFixed(1),
      olderThanDays: String(CLAUDE_CODE_TRANSCRIPT_RETENTION_DAYS),
    });
  } catch (error) {
    log("WARN", "claude-code", "Transcript retention pass failed", {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}
