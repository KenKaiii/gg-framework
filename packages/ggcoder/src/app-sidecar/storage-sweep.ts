// Once a day at sidecar start: age out every conversation store GG Coder
// writes (sessions/, chat-sessions/<agent>/, subagent-sessions/) into the
// 7-day trash, never touching a live goal's conversations, then empty trash
// days past their week.
import fs from "node:fs/promises";
import path from "node:path";
import { liveGoalDirs } from "@kenkaiiii/gg-engine/internal/core/goals-store.js";
import { SessionManager } from "@kenkaiiii/gg-engine/internal/core/session-manager.js";
import { SubAgentStore } from "@kenkaiiii/gg-engine/internal/core/subagent-store.js";
import { emptyTrash, trashDirFor } from "@kenkaiiii/gg-engine/internal/core/trash.js";

const DAY_MS = 86_400_000;
/** Chat agents' conversations and sub-agent transcripts keep 30 days. */
export const SIDE_STORE_RETENTION_DAYS = 30;
const STAMP_FILE = "storage-sweep.json";

export interface StorageSweepOptions {
  agentDir: string;
  sessionsDir: string;
  subagentSessionsDir: string;
  subagentsDir: string;
  /** The user's `sessionRetentionDays` for coding conversations. */
  sessionRetentionDays: number;
  now?: number;
}

export interface StorageSweepReport {
  trashedFiles: number;
  trashedBytes: number;
  archivedFiles: number;
  emptiedTrashDays: number;
}

async function lastSweep(stampPath: string): Promise<number> {
  try {
    const parsed = JSON.parse(await fs.readFile(stampPath, "utf8")) as { at?: unknown };
    return typeof parsed.at === "number" ? parsed.at : 0;
  } catch {
    return 0;
  }
}

/** Run the sweep unless one ran in the last day. Returns null when skipped. */
export async function sweepStorageDaily(
  options: StorageSweepOptions,
): Promise<StorageSweepReport | null> {
  const now = options.now ?? Date.now();
  const stampPath = path.join(options.agentDir, STAMP_FILE);
  const last = await lastSweep(stampPath);
  if (last <= now && now - last < DAY_MS) return null;
  // Claimed before the work, so a second window starting now doesn't repeat it.
  await fs.mkdir(options.agentDir, { recursive: true });
  await fs.writeFile(stampPath, JSON.stringify({ at: now }), "utf8");
  return sweepStorage({ ...options, now });
}

export async function sweepStorage(options: StorageSweepOptions): Promise<StorageSweepReport> {
  const trashDir = trashDirFor(options.agentDir);
  const keepCwds = await liveGoalDirs(options.agentDir);
  const report: StorageSweepReport = {
    trashedFiles: 0,
    trashedBytes: 0,
    archivedFiles: 0,
    emptiedTrashDays: 0,
  };
  const maintain = async (dir: string, retentionDays: number): Promise<void> => {
    const metrics = await new SessionManager(dir).runMaintenance({
      retentionDays,
      keepCwds,
      trashDir,
      now: options.now,
    });
    report.trashedFiles += metrics.deletedFiles;
    report.trashedBytes += metrics.deletedBytes;
    report.archivedFiles += metrics.archivedFiles;
  };

  await maintain(options.sessionsDir, options.sessionRetentionDays);

  const chatRoot = path.resolve(options.sessionsDir, "..", "chat-sessions");
  const chatAgents = await fs.readdir(chatRoot, { withFileTypes: true }).catch(() => []);
  for (const agent of chatAgents) {
    if (agent.isDirectory() && !agent.name.startsWith(".")) {
      await maintain(path.join(chatRoot, agent.name), SIDE_STORE_RETENTION_DAYS);
    }
  }

  // Transcripts a kept sub-agent record still points at stay with it.
  const referenced = await new SubAgentStore(options.subagentsDir)
    .listChildSessionPaths()
    .catch(() => [] as string[]);
  const pruned = await new SessionManager(options.subagentSessionsDir).pruneOldSessions({
    maxAgeDays: SIDE_STORE_RETENTION_DAYS,
    keepPaths: referenced,
    keepCwds,
    trashDir,
  });
  report.trashedFiles += pruned.deletedFiles;
  report.trashedBytes += pruned.freedBytes;

  report.emptiedTrashDays = await emptyTrash(trashDir, undefined, options.now);
  return report;
}
