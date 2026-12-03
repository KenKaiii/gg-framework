// Files dropped into the chat are saved under `<project>/.gg/uploads`. When a
// project's session starts, uploads untouched for 30 days go to the 7-day
// trash, unless a conversation of that project changed in those 30 days
// still names them.
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { encodeCwd } from "@kenkaiiii/gg-engine/internal/core/encode-cwd.js";
import { moveToTrash } from "@kenkaiiii/gg-engine/internal/core/trash.js";
import { resolveSessionPath } from "@kenkaiiii/gg-engine/internal/core/session-storage.js";

const gunzip = promisify(zlib.gunzip);
const DAY_MS = 86_400_000;
export const UPLOAD_RETENTION_DAYS = 30;

/** Every store's folder for `cwd`: coding, each chat agent, and Motion. */
export async function projectSessionDirs(sessionsDir: string, cwd: string): Promise<string[]> {
  const encoded = encodeCwd(cwd);
  const roots = [sessionsDir, path.resolve(sessionsDir, "..", "motion-sessions")];
  const chatRoot = path.resolve(sessionsDir, "..", "chat-sessions");
  for (const agent of await fs.readdir(chatRoot, { withFileTypes: true }).catch(() => [])) {
    if (agent.isDirectory()) roots.push(path.join(chatRoot, agent.name));
  }
  return roots.map((root) => path.join(root, encoded));
}

async function readSession(file: string): Promise<string> {
  // An archived conversation's .jsonl is only a redirect to its .gz (an opened
  // one stays archived until written to): read what it points at.
  const resolved = await resolveSessionPath(file);
  const raw = await fs.readFile(resolved);
  return resolved.endsWith(".gz") ? (await gunzip(raw)).toString("utf8") : raw.toString("utf8");
}

export async function pruneUploads(options: {
  cwd: string;
  /** Folders holding this project's session files. */
  sessionDirs: readonly string[];
  /** Session files always read, whatever their age (the one just opened). */
  alsoScan?: readonly string[];
  trashDir: string;
  retentionDays?: number;
  now?: number;
}): Promise<{ trashed: number }> {
  const now = options.now ?? Date.now();
  const cutoff = now - (options.retentionDays ?? UPLOAD_RETENTION_DAYS) * DAY_MS;
  const uploadsDir = path.join(options.cwd, ".gg", "uploads");
  const stale = new Set<string>();
  for (const entry of await fs.readdir(uploadsDir, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isFile()) continue;
    const stat = await fs.stat(path.join(uploadsDir, entry.name)).catch(() => null);
    if (stat && stat.mtimeMs < cutoff) stale.add(entry.name);
  }
  if (stale.size === 0) return { trashed: 0 };

  const scan = new Set(options.alsoScan ?? []);
  for (const dir of options.sessionDirs) {
    for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
      if (!/\.jsonl(\.gz)?$/.test(name)) continue;
      const file = path.join(dir, name);
      const stat = await fs.stat(file).catch(() => null);
      if (stat && stat.mtimeMs >= cutoff) scan.add(file);
    }
  }
  for (const file of scan) {
    if (stale.size === 0) break;
    // Long conversations make each search slow: let other requests in between.
    await new Promise((resolve) => setImmediate(resolve));
    const text = await readSession(file).catch(() => null);
    // An unreadable conversation might name any of them: keep them all.
    if (text === null) return { trashed: 0 };
    for (const name of stale) if (text.includes(name)) stale.delete(name);
  }

  let trashed = 0;
  for (const name of stale) {
    const file = path.join(uploadsDir, name);
    const outcome = await moveToTrash(file, {
      trashDir: options.trashDir,
      root: path.parse(file).root,
      now,
    }).catch(() => "skipped" as const);
    if (outcome === "moved") trashed++;
  }
  return { trashed };
}
