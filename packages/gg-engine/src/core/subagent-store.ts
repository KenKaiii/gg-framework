import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { environmentSecrets, redactValue } from "@kenkaiiii/gg-ai";
import { log } from "@kenkaiiii/gg-core";
import type { SubAgentSnapshot } from "./subagent-manager.js";

const STORE_VERSION = 1;
const RECORD_LIMIT = 20;
const MAX_STORE_BYTES = 5 * 1024 * 1024;
const MAX_ID_CHARS = 256;
const MAX_TASK_NAME_CHARS = 1_000;
const MAX_TEXT_CHARS = 250_000;
/**
 * A parent's child-agent history outlives the parent's 30-day session window
 * with room to spare: the file is rewritten whenever the parent is reopened,
 * so only a parent nobody has opened in this long loses it.
 */
export const SUBAGENT_RECORD_RETENTION_DAYS = 60;
/** An empty or leftover temp file this old was not written by a save in flight. */
const SETTLED_MS = 60 * 60 * 1000;
/** Retention re-runs at most this often per store, however many sessions open. */
const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const lastPrunedAt = new Map<string, number>();

export interface SubAgentStorePruneResult {
  deletedFiles: number;
  freedBytes: number;
}
const VALID_STATES = new Set([
  "starting",
  "running",
  "completed",
  "failed",
  "interrupted",
  "closed",
  "reaped",
]);

export interface PersistedSubAgentRecord extends SubAgentSnapshot {
  agent_name?: string;
  provider?: string;
  model?: string;
  child_session_id?: string;
  child_session_path?: string;
  collected?: boolean;
}

interface StoreDocument {
  version: typeof STORE_VERSION;
  project: string;
  parent_session_id: string;
  updated_at: number;
  records: PersistedSubAgentRecord[];
}

function projectKey(cwd: string): string {
  const normalized = path.resolve(cwd);
  return createHash("sha256").update(normalized).digest("hex").slice(0, 24);
}

function parentKey(parentSessionId: string): string {
  const readable = parentSessionId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48) || "unknown";
  const digest = createHash("sha256").update(parentSessionId).digest("hex").slice(0, 16);
  return `${readable}-${digest}`;
}

/** Versioned atomic durable state for one project's child-agent workflows. */
export class SubAgentStore {
  constructor(private readonly rootDir: string) {}

  pathFor(cwd: string, parentSessionId: string): string {
    return path.join(this.rootDir, projectKey(cwd), `${parentKey(parentSessionId)}.json`);
  }

  async load(cwd: string, parentSessionId: string): Promise<PersistedSubAgentRecord[]> {
    const filePath = this.pathFor(cwd, parentSessionId);
    try {
      const stat = await fs.stat(filePath);
      if (stat.size > MAX_STORE_BYTES) throw new Error("subagent store exceeds size limit");
      const parsed = JSON.parse(await fs.readFile(filePath, "utf-8")) as Partial<StoreDocument>;
      if (
        parsed.version !== STORE_VERSION ||
        parsed.project !== path.resolve(cwd) ||
        parsed.parent_session_id !== parentSessionId ||
        !Array.isArray(parsed.records)
      ) {
        throw new Error("unsupported or mismatched subagent store");
      }
      return parsed.records.slice(-RECORD_LIMIT).filter(isPersistedRecord);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        log("WARN", "subagent", "Ignoring corrupt subagent state", {
          path: filePath,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return [];
    }
  }

  async save(
    cwd: string,
    parentSessionId: string,
    records: readonly PersistedSubAgentRecord[],
  ): Promise<void> {
    const filePath = this.pathFor(cwd, parentSessionId);
    const directory = path.dirname(filePath);
    // Nothing to remember: no file (load reads a missing one as empty), so
    // every opened session doesn't leave an empty record behind.
    if (records.length === 0) {
      await fs.unlink(filePath).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      await fs.rmdir(directory).catch(() => {});
      return;
    }
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    await fs.chmod(this.rootDir, 0o700);
    await fs.chmod(directory, 0o700);
    const document: StoreDocument = {
      version: STORE_VERSION,
      project: path.resolve(cwd),
      parent_session_id: parentSessionId,
      updated_at: Date.now(),
      records: records.slice(-RECORD_LIMIT).map((record) => ({ ...record })),
    };
    const sanitized = redactValue(document, { secrets: environmentSecrets(process.env) });
    const serialized = `${JSON.stringify(sanitized, null, 2)}\n`;
    if (Buffer.byteLength(serialized) > MAX_STORE_BYTES) {
      throw new Error("subagent store exceeds size limit");
    }
    const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(tempPath, serialized, { mode: 0o600 });
      await fs.chmod(tempPath, 0o600);
      await fs.rename(tempPath, filePath);
      await fs.chmod(filePath, 0o600);
    } finally {
      await fs.unlink(tempPath).catch(() => {});
    }
  }

  /**
   * Drop records nobody will read again: files untouched for `maxAgeDays`,
   * empty ones, and temp files a crashed save left behind. Only `.json` and
   * `.tmp` files directly inside a project folder are considered; symlinks are
   * never followed and anything else is left alone.
   */
  async prune(options: { maxAgeDays: number; now?: number }): Promise<SubAgentStorePruneResult> {
    const result: SubAgentStorePruneResult = { deletedFiles: 0, freedBytes: 0 };
    if (options.maxAgeDays <= 0) return result;
    const now = options.now ?? Date.now();
    const cutoffMs = now - options.maxAgeDays * 86_400_000;
    const projectDirectories = await fs
      .readdir(this.rootDir, { withFileTypes: true })
      .catch(() => [] as Dirent[]);
    for (const projectDirectory of projectDirectories) {
      if (!projectDirectory.isDirectory()) continue;
      const directoryPath = path.join(this.rootDir, projectDirectory.name);
      const files = await fs
        .readdir(directoryPath, { withFileTypes: true })
        .catch(() => [] as Dirent[]);
      for (const file of files) {
        if (!file.isFile()) continue;
        const temp = file.name.endsWith(".tmp");
        if (!temp && !file.name.endsWith(".json")) continue;
        const filePath = path.join(directoryPath, file.name);
        const stat = await fs.lstat(filePath).catch(() => null);
        if (!stat?.isFile()) continue;
        const settled = stat.mtimeMs < now - SETTLED_MS;
        const drop =
          stat.mtimeMs < cutoffMs ||
          (settled &&
            (temp || (stat.size <= MAX_STORE_BYTES && (await isEmptyDocument(filePath)))));
        if (!drop) continue;
        try {
          await fs.unlink(filePath);
          result.deletedFiles += 1;
          result.freedBytes += stat.size;
        } catch {
          // Raced or locked (Windows): the next pass tries again.
        }
      }
      await fs.rmdir(directoryPath).catch(() => {});
    }
    return result;
  }

  /** `prune`, at most once a day per store, so every session open doesn't walk it. Never throws. */
  async pruneDaily(maxAgeDays: number, now = Date.now()): Promise<void> {
    const key = path.resolve(this.rootDir);
    const last = lastPrunedAt.get(key);
    if (last !== undefined && now - last < PRUNE_INTERVAL_MS) return;
    lastPrunedAt.set(key, now);
    try {
      const result = await this.prune({ maxAgeDays, now });
      if (result.deletedFiles === 0) return;
      log("INFO", "subagent", "Old subagent records removed", {
        deletedFiles: String(result.deletedFiles),
        freedMB: (result.freedBytes / 1024 / 1024).toFixed(1),
      });
    } catch (error) {
      log("WARN", "subagent", "Subagent record retention failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** Child transcripts referenced by every durable parent across every project. */
  async listChildSessionPaths(): Promise<string[]> {
    const sessionPaths = new Set<string>();
    let projectDirectories: Dirent[];
    try {
      projectDirectories = await fs.readdir(this.rootDir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        log("WARN", "subagent", "Failed to enumerate durable subagent state", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return [];
    }

    for (const projectDirectory of projectDirectories) {
      if (!projectDirectory.isDirectory()) continue;
      const directoryPath = path.join(this.rootDir, projectDirectory.name);
      let files: Dirent[];
      try {
        files = await fs.readdir(directoryPath, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const file of files) {
        if (!file.isFile() || !file.name.endsWith(".json")) continue;
        const filePath = path.join(directoryPath, file.name);
        try {
          const stat = await fs.stat(filePath);
          if (stat.size > MAX_STORE_BYTES) continue;
          const parsed = JSON.parse(await fs.readFile(filePath, "utf-8")) as Partial<StoreDocument>;
          if (parsed.version !== STORE_VERSION || !Array.isArray(parsed.records)) continue;
          for (const record of parsed.records.slice(-RECORD_LIMIT)) {
            if (isPersistedRecord(record) && record.child_session_path) {
              sessionPaths.add(record.child_session_path);
            }
          }
        } catch {
          // Corrupt records are already handled when their parent is hydrated.
        }
      }
    }
    return [...sessionPaths];
  }
}

/** A record file of this version with no records: nothing to restore. */
async function isEmptyDocument(filePath: string): Promise<boolean> {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, "utf-8")) as Partial<StoreDocument>;
    return (
      parsed.version === STORE_VERSION &&
      Array.isArray(parsed.records) &&
      parsed.records.length === 0
    );
  } catch {
    return false;
  }
}

function isPersistedRecord(value: unknown): value is PersistedSubAgentRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<PersistedSubAgentRecord>;
  const optionalBoundedString = (candidate: unknown): boolean =>
    candidate === undefined ||
    (typeof candidate === "string" && candidate.length <= MAX_TEXT_CHARS);
  return (
    typeof record.agent_id === "string" &&
    record.agent_id.length > 0 &&
    record.agent_id.length <= MAX_ID_CHARS &&
    typeof record.task_name === "string" &&
    record.task_name.length <= MAX_TASK_NAME_CHARS &&
    typeof record.state === "string" &&
    VALID_STATES.has(record.state) &&
    typeof record.started_at === "number" &&
    Number.isFinite(record.started_at) &&
    typeof record.updated_at === "number" &&
    Number.isFinite(record.updated_at) &&
    typeof record.elapsed_ms === "number" &&
    Number.isFinite(record.elapsed_ms) &&
    typeof record.turn_count === "number" &&
    Number.isFinite(record.turn_count) &&
    typeof record.tool_use_count === "number" &&
    Number.isFinite(record.tool_use_count) &&
    !!record.token_usage &&
    typeof record.token_usage.input === "number" &&
    Number.isFinite(record.token_usage.input) &&
    typeof record.token_usage.output === "number" &&
    Number.isFinite(record.token_usage.output) &&
    optionalBoundedString(record.output) &&
    optionalBoundedString(record.error) &&
    optionalBoundedString(record.current_activity) &&
    optionalBoundedString(record.child_session_path) &&
    optionalBoundedString(record.cwd)
  );
}
