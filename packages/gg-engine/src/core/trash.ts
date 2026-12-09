// Cleanup sends removed files to `~/.gg/trash/<YYYY-MM-DD>/` instead of
// deleting them, so anything pruned by mistake can be pulled back for 7 days.
import fs from "node:fs/promises";
import path from "node:path";

const DAY_MS = 86_400_000;
const DAY_DIR = /^\d{4}-\d{2}-\d{2}$/;
/** Days a trashed file is kept before it is really deleted. */
export const TRASH_RETENTION_DAYS = 7;

/** Default trash folder under the agent dir (`~/.gg`). */
export function trashDirFor(agentDir: string): string {
  return path.join(agentDir, "trash");
}

/**
 * The trash for a store under `agentDir`, or undefined for a store elsewhere
 * (tests and custom roots), which keeps deleting directly.
 */
export function trashFor(agentDir: string, storeDir: string): string | undefined {
  const rel = path.relative(path.resolve(agentDir), path.resolve(storeDir));
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? trashDirFor(agentDir) : undefined;
}

/** Errors that mean "held or on another volume right now": leave it for the next pass. */
const RETRY_LATER = new Set(["EXDEV", "EBUSY", "EPERM", "EACCES", "ENOTEMPTY"]);

function dayStamp(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

async function exists(target: string): Promise<boolean> {
  return fs.lstat(target).then(
    () => true,
    () => false,
  );
}

/** Files and bytes under `target` (a file or a folder); symlinks count as themselves. */
export async function pathUsage(target: string): Promise<{ files: number; bytes: number }> {
  let stat;
  try {
    stat = await fs.lstat(target);
  } catch {
    return { files: 0, bytes: 0 };
  }
  if (!stat.isDirectory()) return { files: 1, bytes: stat.size };
  const total = { files: 0, bytes: 0 };
  for (const name of await fs.readdir(target).catch(() => [] as string[])) {
    const usage = await pathUsage(path.join(target, name));
    total.files += usage.files;
    total.bytes += usage.bytes;
  }
  return total;
}

export type TrashOutcome = "moved" | "missing" | "skipped";

/**
 * Move `target` into `<trashDir>/<today>/<its path under root>`. A file that
 * is held (EBUSY) or on another volume (EXDEV) is left where it is for the
 * next pass, never forced.
 */
export async function moveToTrash(
  target: string,
  options: { trashDir: string; root: string; now?: number },
): Promise<TrashOutcome> {
  const rel = path.relative(path.resolve(options.root), path.resolve(target));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Refusing to trash ${target}: it is not under ${options.root}`);
  }
  if (!(await exists(target))) return "missing";
  const base = path.join(options.trashDir, dayStamp(options.now ?? Date.now()), rel);
  let dest = base;
  for (let n = 2; await exists(dest); n++) dest = `${base}~${n}`;
  try {
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.rename(target, dest);
    return "moved";
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? "";
    if (code === "ENOENT") return "missing";
    if (RETRY_LATER.has(code)) return "skipped";
    throw error;
  }
}

/**
 * Remove `target`: into the trash when `trashDir` is given, otherwise
 * deleted outright. Returns what it freed from its original place.
 */
export async function discard(
  target: string,
  options: { trashDir?: string; root: string; now?: number },
): Promise<{ files: number; bytes: number }> {
  const usage = await pathUsage(target);
  if (usage.files === 0 && !(await exists(target))) return usage;
  if (options.trashDir) {
    const outcome = await moveToTrash(target, {
      trashDir: options.trashDir,
      root: options.root,
      now: options.now,
    });
    return outcome === "moved" ? usage : { files: 0, bytes: 0 };
  }
  try {
    await fs.rm(target, { recursive: true, force: true });
    return usage;
  } catch (error) {
    if (RETRY_LATER.has((error as NodeJS.ErrnoException).code ?? "")) return { files: 0, bytes: 0 };
    throw error;
  }
}

/** Delete trash day folders older than `days`. Returns how many folders went. */
export async function emptyTrash(
  trashDir: string,
  days: number = TRASH_RETENTION_DAYS,
  now: number = Date.now(),
): Promise<number> {
  let names: string[];
  try {
    names = await fs.readdir(trashDir);
  } catch {
    return 0;
  }
  const cutoff = dayStamp(now - days * DAY_MS);
  let removed = 0;
  for (const name of names) {
    if (!DAY_DIR.test(name) || name >= cutoff) continue;
    try {
      await fs.rm(path.join(trashDir, name), { recursive: true, force: true });
      removed++;
    } catch {
      // A file still held (Windows) is retried on the next pass.
    }
  }
  return removed;
}
