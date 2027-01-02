import fs from "node:fs/promises";
import { createReadStream, realpathSync } from "node:fs";
import readline from "node:readline";
import os from "node:os";
import path from "node:path";
import type { Message, MessageProvenance } from "@kenkaiiii/gg-ai";
import { estimateMessageTokens } from "./compaction/token-estimator.js";
import { SessionModelReader, savedReadout } from "./session-model.js";
import { getAppPaths } from "../config.js";
import { encodeCwd, stripExtendedLengthPrefix } from "./encode-cwd.js";
import { CHECKOUT_RECORD_KIND, parseCheckoutRecord } from "./checkout-record.js";
import { getUserSessionPrompt } from "./session-preview.js";
import { isSessionPath, openSessionReadStream, resolveSessionPath } from "./session-storage.js";
import { parseForeignTranscript } from "./foreign-session-import.js";
import { SESSION_RECENT_INDEX_FILE, SessionSummaryIndex } from "./session-summary-index.js";
import type { ProjectSource, DiscoveredProject, RecentSession } from "@kenkaiiii/gg-protocol";
export type { ProjectSource, DiscoveredProject, RecentSession };

export interface DiscoverProjectsOptions {
  /** The user's configured projects folder; always scanned when set. */
  projectsRoot?: string;
  /**
   * Extra folders the user has explicitly added as project roots. Scanned like
   * `projectsRoot`; an explicit list beats inference, which stays as the
   * zero-config default for people who never open Settings.
   */
  extraRoots?: readonly string[];
  /** Project paths the user dismissed from the picker. */
  hiddenPaths?: readonly string[];
  /**
   * Folders whose contents are never projects (Goal workspaces under
   * `~/.gg/goals`). Anything at or below one of these is dropped.
   */
  excludeRoots?: readonly string[];
}

/**
 * Scan ggcoder + Claude Code + Codex session stores AND the user's project
 * folders, returning one row per project sorted most-recent first. Duplicates
 * (same cwd) are collapsed; the `sources` field lists every store the project
 * appeared in so the picker can show a combined badge.
 *
 * Session stores alone only ever surface projects you have *already opened with
 * an agent*, so a folder full of real projects stayed invisible until each one
 * had been opened by some other route. The filesystem pass fixes that: it lists
 * the direct children of every known project root, tagged `folder`.
 */
export async function discoverProjects(
  options: DiscoverProjectsOptions = {},
): Promise<DiscoveredProject[]> {
  const [gg, cc, cx] = await Promise.all([
    discoverGgcoderProjects(options.excludeRoots ?? []),
    discoverClaudeProjects(options.excludeRoots ?? []),
    discoverCodexProjects(),
  ]);

  const fromSessions = [...gg, ...cc, ...cx];
  const folders = await discoverFolderProjects(
    resolveProjectRoots(options.projectsRoot, options.extraRoots, fromSessions),
  );

  const byPath = new Map<string, DiscoveredProject>();
  for (const p of [...fromSessions, ...folders]) {
    const existing = byPath.get(p.path);
    if (!existing) {
      byPath.set(p.path, p);
      continue;
    }
    // A folder's mtime is not activity: a checkout or a build touching the
    // directory must not reorder a project above one you actually worked in.
    // Session recency wins whenever any session store knows this project.
    const merged = mergeSources(existing.sources, p.sources);
    const sessionOnly = [existing, p].filter((row) => !isFolderOnly(row.sources));
    byPath.set(p.path, {
      name: existing.name,
      path: existing.path,
      lastActiveMs: Math.max(
        ...(sessionOnly.length > 0 ? sessionOnly : [existing, p]).map((r) => r.lastActiveMs),
      ),
      lastActiveDisplay: "", // recomputed below
      sources: merged,
    });
  }

  // Hiding is by resolved path so a row dismissed once stays gone regardless of
  // which store re-surfaces it later.
  const hidden = new Set((options.hiddenPaths ?? []).map((p) => path.resolve(p)));
  const excluded = (options.excludeRoots ?? []).map((root) => path.resolve(root));
  const isExcluded = (target: string): boolean =>
    excluded.some((root) => {
      const relative = path.relative(root, path.resolve(target));
      return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
    });
  const merged = Array.from(byPath.values())
    .filter((p) => !hidden.has(p.path) && !isExcluded(p.path))
    .map((p) => ({
      ...p,
      lastActiveDisplay: formatRelativeTime(p.lastActiveMs),
    }));
  merged.sort((a, b) => b.lastActiveMs - a.lastActiveMs);
  return merged;
}

const SOURCE_ORDER: Record<ProjectSource, number> = {
  ggcoder: 0,
  "claude-code": 1,
  codex: 2,
  folder: 3,
};

function isFolderOnly(sources: ProjectSource[]): boolean {
  return sources.length === 1 && sources[0] === "folder";
}

function mergeSources(a: ProjectSource[], b: ProjectSource[]): ProjectSource[] {
  const set = new Set<ProjectSource>([...a, ...b]);
  return Array.from(set).sort((x, y) => SOURCE_ORDER[x] - SOURCE_ORDER[y]);
}

/**
 * Scan ~/.gg/sessions/. Each session directory's name is the encoded cwd
 * (slashes → underscores), but that encoding is lossy: any real path segment
 * containing a literal underscore round-trips wrong (e.g. `my_app` decodes to
 * `.../my/app`, which doesn't exist, so the project silently vanished from the
 * picker). So — like Claude Code discovery — we read the real cwd out of the
 * session header (`{"type":"session",...,"cwd":"/abs"}`) and only fall back to
 * decoding the directory name when no header carries a cwd.
 */
async function discoverGgcoderProjects(
  excludeRoots: readonly string[],
): Promise<DiscoveredProject[]> {
  const sessionsDir = getAppPaths().sessionsDir;
  let entries: string[];
  try {
    entries = await fs.readdir(sessionsDir);
  } catch {
    return [];
  }
  // Stores of excluded folders (temp dirs, worktrees, goals) are dropped from
  // the result anyway; skipped by name here, they cost no walk or header read.
  // Temp folders alone can be hundreds of stores (evals, tests).
  const skipped = excludeRoots
    .map((root) => encodeCwd(path.resolve(root)))
    .filter((name) => name.length > 0);
  entries = entries.filter((entry) => !skipped.some((name) => isNamedUnder(entry, name, "_")));

  // Per-entry work is independent I/O (readdir + stat + a header read), so it
  // runs concurrently; sequentially this dominated picker load time once a user
  // had dozens of session stores.
  const results = await mapConcurrent(entries, async (entry): Promise<DiscoveredProject | null> => {
    const dir = path.join(sessionsDir, entry);
    if (!(await isDirectory(dir))) return null;
    // One walk serves both reads: newest first.
    const files = await collectGgcoderSessionFiles(dir, 2);
    files.sort((a, b) => b.mtime - a.mtime);
    const mtime = await lastUsedGgcoderSessionMtime(files);
    if (mtime === null) return null;

    const rawCwd =
      (await readFirstFromGgcoderFiles(files, ggcoderCwdExtractor)) ??
      fallbackUnderscoreDecode(entry);
    if (!rawCwd) return null;
    // Normalize traversal segments (e.g. an agent launched with cwd
    // `.../src-tauri/../..`) so the basename isn't a stray "..", and drop any
    // Windows extended-length prefix so a session recorded as `\\?\C:\proj`
    // (what Rust's canonicalize used to hand the sidecar) resolves to the same
    // project as a plain `C:\proj` instead of listing a prefixed duplicate.
    const cwd = path.resolve(stripExtendedLengthPrefix(rawCwd));
    if (!(await isDirectory(cwd))) return null;

    return {
      name: path.basename(cwd),
      path: cwd,
      lastActiveMs: mtime,
      lastActiveDisplay: formatRelativeTime(mtime),
      sources: ["ggcoder"],
    };
  });
  return results.filter((p): p is DiscoveredProject => p !== null);
}

/**
 * Bounded-concurrency `Promise.all`. Discovery fans out over hundreds of
 * session files; an unbounded `Promise.all` exhausts the file-descriptor limit
 * on a large store, while running sequentially is needlessly slow.
 */
const IO_CONCURRENCY = 32;

async function mapConcurrent<T, R>(
  items: readonly T[],
  fn: (item: T) => Promise<R>,
  limit = IO_CONCURRENCY,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) {
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * Is `value` an absolute path on ANY platform?
 *
 * `path.isAbsolute` is platform-bound, but a session store is portable: read on
 * Windows it carries `C:\Users\…` / `\\server\share\…`, on POSIX `/Users/…`.
 * The old POSIX-only `startsWith("/")` check silently rejected every Windows
 * cwd header, so discovery fell back to the lossy directory-name decode and
 * every project/session vanished from the picker on Windows.
 */
export function isAbsoluteCwd(value: string): boolean {
  return path.posix.isAbsolute(value) || path.win32.isAbsolute(value);
}

/**
 * Best-effort decode of a ggcoder session directory name back to a cwd, used
 * only when the session files carry no `cwd` header. Lossy by design (literal
 * underscores are indistinguishable from separators); the caller still verifies
 * the result is an existing directory.
 *
 * `encodeCwd` drops the drive colon (`C:\a\b` → `C_a_b`), so on Windows we
 * re-attach it for a leading single-letter segment; otherwise a decoded
 * `/C/a/b` names a directory that never exists and the project disappears.
 */
function fallbackUnderscoreDecode(entry: string): string {
  if (process.platform === "win32") {
    const parts = entry.split("_");
    if (parts.length > 1 && /^[A-Za-z]$/.test(parts[0]!)) {
      return `${parts[0]}:\\${parts.slice(1).join("\\")}`;
    }
    return entry.replace(/_/g, "\\");
  }
  return "/" + entry.replace(/_/g, "/");
}

/**
 * Scan ~/.claude/projects/. Claude Code's directory encoding replaces every
 * "/" with "-", which is genuinely ambiguous — a real dash in a path component
 * (e.g. "gg-coder") collides with the separator. So we extract the cwd from
 * the JSONL events themselves; Claude writes it into user/assistant records.
 * Falls back to a best-effort dash decode only if no event carries a cwd.
 */
async function discoverClaudeProjects(
  excludeRoots: readonly string[],
): Promise<DiscoveredProject[]> {
  const projectsDir = path.join(os.homedir(), ".claude", "projects");
  let entries: string[];
  try {
    entries = await fs.readdir(projectsDir);
  } catch {
    return [];
  }
  // As for GG's own store: excluded folders' stores are skipped by name.
  const skipped = excludeRoots.map((root) => claudeDirName(path.resolve(root)));
  entries = entries.filter((entry) => !skipped.some((name) => isNamedUnder(entry, name, "-")));

  const results = await mapConcurrent(entries, async (entry): Promise<DiscoveredProject | null> => {
    const dir = path.join(projectsDir, entry);
    const mtime = await maxJsonlMtime(dir);
    if (mtime === null) return null;

    const cwd = (await readFirstFromJsonlDir(dir, claudeCwdExtractor)) ?? fallbackDashDecode(entry);
    if (!cwd) return null;
    if (!(await isDirectory(cwd))) return null;

    return {
      name: path.basename(cwd),
      path: cwd,
      lastActiveMs: mtime,
      lastActiveDisplay: formatRelativeTime(mtime),
      sources: ["claude-code"],
    };
  });
  return results.filter((p): p is DiscoveredProject => p !== null);
}

/**
 * Scan ~/.codex/sessions/. Codex stores sessions flat by date
 * (`YYYY/MM/DD/rollout-*.jsonl`) with the cwd embedded in the first user
 * message as `<environment_context><cwd>/abs/path</cwd>...</environment_context>`.
 * We group sessions by extracted cwd and take max mtime per group.
 */
async function discoverCodexProjects(): Promise<DiscoveredProject[]> {
  const sessionsDir = path.join(os.homedir(), ".codex", "sessions");
  if (!(await isDirectory(sessionsDir))) return [];

  // Layout is YYYY/MM/DD/*.jsonl — depth 4 covers it.
  const files = await collectJsonlFiles(sessionsDir, 4);
  if (files.length === 0) return [];

  // Process newest first so per-cwd we always start with the latest mtime.
  files.sort((a, b) => b.mtime - a.mtime);

  const cwds = await mapConcurrent(files, (f) => readFirstFromFile(f.path, codexCwdExtractor));

  const byCwd = new Map<string, number>();
  files.forEach((f, i) => {
    const cwd = cwds[i];
    if (!cwd) return;
    const prev = byCwd.get(cwd);
    if (prev === undefined || f.mtime > prev) byCwd.set(cwd, f.mtime);
  });

  const results = await mapConcurrent(
    Array.from(byCwd),
    async ([cwd, mtime]): Promise<DiscoveredProject | null> => {
      if (!(await isDirectory(cwd))) return null;
      return {
        name: path.basename(cwd),
        path: cwd,
        lastActiveMs: mtime,
        lastActiveDisplay: formatRelativeTime(mtime),
        sources: ["codex"],
      };
    },
  );
  return results.filter((p): p is DiscoveredProject => p !== null);
}

/**
 * How many already-known projects must share a parent directory before that
 * parent is treated as a project root in its own right. Users keep more than
 * one "projects folder" (the configured root plus wherever the rest actually
 * live), but only one is configurable — so a directory that has repeatedly
 * acted like a root is inferred from evidence rather than guessed.
 */
const INFERRED_ROOT_MIN_PROJECTS = 3;

/** Directory names that are never a project of their own. */
const FOLDER_SCAN_IGNORED = new Set([
  "node_modules",
  "dist",
  "build",
  "out",
  "target",
  "vendor",
  "coverage",
  "tmp",
  "temp",
  "Library",
  "Applications",
  // GG Motion's and GG Chat's workspaces live in the projects root but are not codebases.
  "GG Motion",
  "GG Chat",
]);

/**
 * Which directories should be scanned for project folders: the configured root,
 * plus any parent that already holds several known projects.
 *
 * Scanning the home directory, a filesystem/temp root or a hidden tool folder
 * would list mail, music, scratch dirs and tool state as "projects", so those
 * are never inferred as roots no matter how many sessions point inside them.
 * Roots the user configured are always scanned.
 */
function resolveProjectRoots(
  projectsRoot: string | undefined,
  extraRoots: readonly string[] | undefined,
  discovered: DiscoveredProject[],
): string[] {
  const roots = new Set<string>();
  const configured = projectsRoot?.trim();
  if (configured) roots.add(path.resolve(configured));
  for (const extra of extraRoots ?? []) {
    const trimmed = extra.trim();
    if (trimmed) roots.add(path.resolve(trimmed));
  }

  const counts = new Map<string, number>();
  const seen = new Set<string>();
  for (const project of discovered) {
    if (seen.has(project.path)) continue;
    seen.add(project.path);
    const parent = path.dirname(project.path);
    if (parent === project.path) continue;
    counts.set(parent, (counts.get(parent) ?? 0) + 1);
  }
  for (const [parent, count] of counts) {
    if (count >= INFERRED_ROOT_MIN_PROJECTS && !isUnscannableRoot(parent)) roots.add(parent);
  }

  return Array.from(roots);
}

function isUnscannableRoot(dir: string): boolean {
  // Hidden folders hold tool state, not projects: GG Coder's own `.gg` keeps
  // uploads, plans and throwaway PR worktrees. Sessions in a few of those
  // worktrees must not list every folder beside them as a project.
  if (isInsideHiddenFolder(dir)) return true;
  const resolved = resolveExistingPath(dir);
  if (resolved === resolveExistingPath(path.parse(resolved).root)) return true;
  if (resolved === resolveExistingPath(os.homedir())) return true;
  // Scratch checkouts and test fixtures cluster as direct children of the temp
  // dir, which would otherwise infer it as a root and list every stale
  // `tmp.XXXX` as a project. Resolve symlinks before comparing because macOS
  // reports the same temp directory through both `/var` and `/private/var`.
  // Only the temp dir itself is barred — a real projects folder below it is
  // still scannable.
  return resolved === resolveExistingPath(os.tmpdir());
}

/**
 * Is `dir` a dot-folder or inside one (`.gg`, `.cache/checkouts`)? Checks the
 * path as discovered rather than symlink-resolved, so it matches what the
 * picker shows. Splits on both separators because Claude Code and Codex cwds
 * are raw transcript strings.
 */
function isInsideHiddenFolder(dir: string): boolean {
  return path
    .resolve(dir)
    .split(/[\\/]/)
    .some((segment) => segment.startsWith("."));
}

function resolveExistingPath(dir: string): string {
  const resolved = path.resolve(dir);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
}

/**
 * List the direct children of each project root as projects. Directory mtime
 * stands in for "last active" — imprecise, but these rows are session-less by
 * definition and merging keeps real session recency where it exists.
 */
async function discoverFolderProjects(roots: string[]): Promise<DiscoveredProject[]> {
  const candidates: { name: string; path: string }[] = [];
  for (const root of roots) {
    let entries;
    try {
      entries = await fs.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      if (entry.name.startsWith(".")) continue;
      if (FOLDER_SCAN_IGNORED.has(entry.name)) continue;
      candidates.push({ name: entry.name, path: path.join(root, entry.name) });
    }
  }

  // `stat` (not `lstat`) so a symlinked project folder resolves to its target:
  // `readdir` reports a symlink as neither file nor directory, so checking the
  // dirent alone would silently drop linked-in projects.
  const rows = await mapConcurrent(candidates, async (c): Promise<DiscoveredProject | null> => {
    try {
      const stats = await fs.stat(c.path);
      if (!stats.isDirectory()) return null;
      return {
        name: c.name,
        path: c.path,
        lastActiveMs: stats.mtimeMs,
        lastActiveDisplay: formatRelativeTime(stats.mtimeMs),
        sources: ["folder"],
      };
    } catch {
      return null;
    }
  });
  return rows.filter((r): r is DiscoveredProject => r !== null);
}

async function isDirectory(p: string): Promise<boolean> {
  try {
    const s = await fs.stat(p);
    return s.isDirectory();
  } catch {
    return false;
  }
}

async function maxJsonlMtime(dir: string): Promise<number | null> {
  if (!(await isDirectory(dir))) return null;
  const files = await collectJsonlFiles(dir, 2);
  if (files.length === 0) return null;
  let max = 0;
  for (const f of files) if (f.mtime > max) max = f.mtime;
  return max > 0 ? max : null;
}

/**
 * Last activity in a ggcoder session store, counting only sessions that
 * recorded a message. A session writes its header as soon as it starts, so a
 * header-only file means the project was opened, not worked in; the same rule
 * `listRecentSessions` applies. Compaction checkpoints re-save their messages,
 * so compacted conversations still count.
 */
async function lastUsedGgcoderSessionMtime(
  /** The store's session files, newest first: the first used one is the latest activity. */
  files: readonly { path: string; mtime: number }[],
): Promise<number | null> {
  for (const file of files) {
    if (await readFirstFromGgcoderFile(file.path, ggcoderMessageExtractor)) return file.mtime;
  }
  return null;
}

/**
 * Walk `dir` up to `maxDepth` levels deep collecting every .jsonl file. Used
 * for both Claude Code (top-level + `<uuid>/subagents/`) and Codex
 * (`YYYY/MM/DD/`) layouts.
 */
async function collectJsonlFiles(
  dir: string,
  maxDepth: number,
): Promise<{ path: string; mtime: number }[]> {
  const out: { path: string; mtime: number }[] = [];
  await walk(dir, 0);
  return out;

  async function walk(current: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(current, e.name);
      if (e.isFile() && e.name.endsWith(".jsonl")) {
        try {
          const s = await fs.stat(full);
          out.push({ path: full, mtime: s.mtimeMs });
        } catch {
          // skip unreadable
        }
      } else if (e.isDirectory() && depth < maxDepth) {
        await walk(full, depth + 1);
      }
    }
  }
}

async function collectGgcoderSessionFiles(
  dir: string,
  maxDepth: number,
): Promise<{ path: string; mtime: number }[]> {
  const byResolvedPath = new Map<string, { path: string; mtime: number }>();
  await walk(dir, 0);
  return [...byResolvedPath.values()];

  async function walk(current: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    // A store can hold hundreds of files: they're read a few at a time, not
    // one after another (callers run many stores at once, so a few each).
    const found = await mapConcurrent(
      entries.filter((entry) => entry.isFile() && isSessionPath(entry.name)),
      async (entry) => {
        try {
          const resolvedPath = await resolveRemembered(path.join(current, entry.name));
          const stat = await fs.stat(resolvedPath);
          return { path: resolvedPath, mtime: stat.mtimeMs };
        } catch {
          // Ignore malformed redirects, incomplete archives, and raced files.
          return null;
        }
      },
      FILES_PER_STORE,
    );
    for (const file of found) if (file) byResolvedPath.set(file.path, file);
    for (const entry of entries) {
      if (entry.isDirectory() && depth < maxDepth && !entry.name.endsWith(".assets")) {
        await walk(path.join(current, entry.name), depth + 1);
      }
    }
  }
}

const FILES_PER_STORE = 4;

// Most session files are archive redirects: reading each one on every listing
// cost more than the rest of the walk. A redirect is kept while the file's
// size and mtime hold; a target that has gone is resolved afresh.
const redirects = new Map<string, { size: number; mtimeMs: number; target: string }>();
async function resolveRemembered(file: string): Promise<string> {
  const stat = await fs.stat(file);
  const known = redirects.get(file);
  if (known && known.size === stat.size && known.mtimeMs === stat.mtimeMs) {
    if (known.target === file) return file;
    try {
      await fs.access(known.target);
      return known.target;
    } catch {
      // Moved or removed since: resolve it again.
    }
  }
  const target = await resolveSessionPath(file);
  redirects.set(file, { size: stat.size, mtimeMs: stat.mtimeMs, target });
  return target;
}

type LineExtractor = (line: string) => string | null;

const claudeCwdExtractor: LineExtractor = (line) => {
  try {
    const parsed = JSON.parse(line) as { cwd?: unknown };
    if (typeof parsed.cwd === "string" && isAbsoluteCwd(parsed.cwd)) return parsed.cwd;
  } catch {
    // skip malformed
  }
  return null;
};

// ggcoder session files open with a `{"type":"session",...,"cwd":"/abs"}` header
// that stores the real cwd verbatim. Prefer it over decoding the directory name,
// whose slash→underscore encoding is lossy for paths containing literal
// underscores (e.g. `my_app` would wrongly decode to `.../my/app`).
const ggcoderCwdExtractor: LineExtractor = (line) => {
  try {
    const parsed = JSON.parse(line) as { type?: unknown; cwd?: unknown };
    if (parsed.type === "session" && typeof parsed.cwd === "string" && isAbsoluteCwd(parsed.cwd)) {
      return parsed.cwd;
    }
  } catch {
    // skip malformed
  }
  return null;
};

// Hits on the first message entry; a session counts as used once it has one.
const ggcoderMessageExtractor: LineExtractor = (line) => {
  try {
    const parsed = JSON.parse(line) as { type?: unknown };
    if (parsed.type === "message") return "message";
  } catch {
    // skip malformed
  }
  return null;
};

const CODEX_CWD_RE = /<cwd>([^<]+)<\/cwd>/;
const codexCwdExtractor: LineExtractor = (line) => {
  // Current format (openai/codex protocol.rs, late-2025+): RolloutLine wraps
  // SessionMeta / TurnContext items with `{ type, payload: { cwd, ... } }`.
  // First line is always SessionMeta, so this hits on read 1.
  try {
    const parsed = JSON.parse(line) as { payload?: { cwd?: unknown } };
    const cwd = parsed.payload?.cwd;
    if (typeof cwd === "string" && isAbsoluteCwd(cwd)) return cwd;
  } catch {
    // not JSON or unexpected shape; fall through to legacy regex
  }
  // Legacy format (pre-late-2025): cwd embedded as <cwd>...</cwd> inside an
  // <environment_context> user-message string.
  const m = CODEX_CWD_RE.exec(line);
  if (m && m[1] && isAbsoluteCwd(m[1])) return m[1];
  return null;
};

/**
 * Walk all plain Claude/Codex JSONL files under `dir` newest-first, returning
 * the first non-null extractor result.
 */
async function readFirstFromJsonlDir(
  dir: string,
  extractor: LineExtractor,
): Promise<string | null> {
  const files = await collectJsonlFiles(dir, 2);
  if (files.length === 0) return null;
  files.sort((a, b) => b.mtime - a.mtime);
  for (const f of files) {
    const v = await readFirstFromFile(f.path, extractor);
    if (v) return v;
  }
  return null;
}

async function readFirstFromGgcoderFiles(
  /** Newest first. */
  files: readonly { path: string; mtime: number }[],
  extractor: LineExtractor,
): Promise<string | null> {
  for (const file of files) {
    const value = await readFirstFromGgcoderFile(file.path, extractor);
    if (value) return value;
  }
  return null;
}

/**
 * Stream one ggcoder session file, plain or archived, and return the first
 * non-null extractor result. Line-capped like {@link readFirstFromFile}.
 */
async function readFirstFromGgcoderFile(
  file: string,
  extractor: LineExtractor,
): Promise<string | null> {
  try {
    const { stream, close } = await openSessionReadStream(file);
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    try {
      let lines = 0;
      for await (const line of rl) {
        if (++lines > 200) break;
        const value = extractor(line);
        if (value) return value;
      }
    } finally {
      // Always via close(): destroying the gunzip alone strands the source fd.
      rl.close();
      close();
    }
  } catch {
    // A corrupt archive must not hide otherwise valid projects in this store.
  }
  return null;
}

/**
 * Stream `file` line-by-line and return the first non-null extractor result.
 * Caps lines so a giant transcript can't stall discovery.
 */
async function readFirstFromFile(file: string, extractor: LineExtractor): Promise<string | null> {
  return new Promise((resolve) => {
    const stream = createReadStream(file, { encoding: "utf-8" });
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    let lines = 0;
    let done = false;
    const MAX_LINES = 200;
    // Resolve before tearing down. rl.close() synchronously emits 'close',
    // and if the close handler resolves first our real value gets swallowed.
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      resolve(value);
      rl.close();
      stream.destroy();
    };
    rl.on("line", (line) => {
      if (done) return;
      lines++;
      if (lines > MAX_LINES) {
        finish(null);
        return;
      }
      const v = extractor(line);
      if (v) finish(v);
    });
    rl.on("close", () => finish(null));
    rl.on("error", () => finish(null));
    stream.on("error", () => finish(null));
  });
}

function fallbackDashDecode(entry: string): string | null {
  // Strip leading "-" then turn remaining "-" into "/". Lossy by design — only
  // used when the JSONLs have no cwd events; the caller still verifies the
  // result is an existing directory.
  if (!entry.startsWith("-")) return null;
  const body = entry.slice(1);
  if (process.platform === "win32") {
    // Claude Code on Windows encodes `C:\a\b` as `C--a-b` (drive colon → dash).
    const drive = /^([A-Za-z])--(.*)$/.exec(body);
    if (drive) return `${drive[1]}:\\${drive[2]!.replace(/-/g, "\\")}`;
    return body.replace(/-/g, "\\");
  }
  return "/" + body.replace(/-/g, "/");
}

/** Short "5m ago" style label for a millisecond timestamp; "—" for 0. */
export function formatRelativeTime(ms: number): string {
  if (ms === 0) return "—";
  const diff = Date.now() - ms;
  if (diff < 60_000) return "just now";
  const min = 60_000;
  const hour = 60 * min;
  const day = 24 * hour;
  const week = 7 * day;
  const month = 30 * day;
  if (diff < hour) return `${Math.floor(diff / min)}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  if (diff < week) return `${Math.floor(diff / day)}d ago`;
  if (diff < month) return `${Math.floor(diff / week)}w ago`;
  return `${Math.floor(diff / month)}mo ago`;
}

// ── Recent sessions (ggcoder) ──────────────────────────────

/**
 * List the most recent ggcoder conversations for a project cwd. Compaction
 * checkpoints share a conversation id, so only the newest resumable checkpoint
 * is shown. Legacy labels win; otherwise the first real user prompt is used.
 */
export async function listRecentSessions(
  cwd: string,
  limit = 5,
  sessionsDir = getAppPaths().sessionsDir,
  /** More folders whose conversations belong to this project (its worktrees). */
  extraCwds: readonly string[] = [],
): Promise<RecentSession[]> {
  const dirs = [cwd, ...extraCwds].map((dir) => path.join(sessionsDir, encodeCwd(dir)));
  const files = (await Promise.all(dirs.map((dir) => collectGgcoderSessionFiles(dir, 1)))).flat();
  if (files.length === 0) return [];
  files.sort((a, b) => b.mtime - a.mtime);

  // Ordered by the last message, not the file's mtime: opening a session
  // writes to it (its branch record, an archive thaw) without anyone talking
  // in it, and that must not lift it to the top. A message is never newer than
  // its file, so once a file's mtime falls below the limit-th newest message
  // seen, no later file can rank higher.
  // Each file's summary is kept by its size and mtime: only files that
  // changed since the last listing are parsed again, across restarts too.
  const byDir = new Map<string, Set<string>>();
  for (const f of files) {
    const dir = path.dirname(f.path);
    const names = byDir.get(dir) ?? new Set<string>();
    names.add(path.basename(f.path));
    byDir.set(dir, names);
  }
  await Promise.all([...byDir].map(([dir, names]) => recentIndex(dir).retain(names)));
  const kept: RecentSummary[] = [];
  const seenConversationIds = new Set<string>();
  for (const f of files) {
    if (kept.length >= limit) {
      const cutoff = kept.map((s) => s.lastActiveMs).sort((x, y) => y - x)[limit - 1] ?? 0;
      if (f.mtime < cutoff) break;
    }
    const parsed = await recentIndex(path.dirname(f.path)).summary(f.path, readSessionSummary);
    if (!parsed) continue;
    // An empty new session isn't listed yet, but a continuation of a conversation
    // (an accepted plan's build, a checkpoint) is its tip from the start: listing
    // the parent instead showed the conversation twice beside its open window.
    if (parsed.messageCount === 0 && parsed.conversationId === parsed.id) continue;
    if (seenConversationIds.has(parsed.conversationId)) continue;
    seenConversationIds.add(parsed.conversationId);
    kept.push(parsed);
  }
  await Promise.all([...byDir.keys()].map((dir) => recentIndex(dir).flush()));
  return kept
    .sort((x, y) => y.lastActiveMs - x.lastActiveMs)
    .slice(0, limit)
    .map(({ recorded, activeContextTokens, ...session }) => {
      // Re-resolve the catalog on each listing, not when the index was written.
      const reader = new SessionModelReader();
      if (recorded) reader.add({ type: "session", ...recorded });
      const prefs = reader.result();
      return {
        ...session,
        ...(prefs ? { readout: savedReadout(prefs, activeContextTokens) } : {}),
        lastActiveDisplay: formatRelativeTime(session.lastActiveMs),
      };
    });
}

/** A parsed session as the index keeps it: its time is shown relative to now, so not stored. */
type RecentSummary = Omit<ParsedRecentSession, "lastActiveDisplay" | "readout"> & {
  recorded: { provider: string; model: string; thinkingLevel: string | null } | null;
  activeContextTokens: number;
};

const recentIndexes = new Map<string, SessionSummaryIndex<RecentSummary>>();
function recentIndex(dir: string): SessionSummaryIndex<RecentSummary> {
  const key = path.resolve(dir);
  let index = recentIndexes.get(key);
  if (!index) {
    index = new SessionSummaryIndex<RecentSummary>(key, {
      file: SESSION_RECENT_INDEX_FILE,
      validate: isRecentSummary,
      // Rebuild cached rows once to include branch and issue metadata.
      version: 4,
    });
    recentIndexes.set(key, index);
  }
  return index;
}

const LAST_RUNS: ReadonlySet<unknown> = new Set([
  "completed",
  "failed",
  "aborted",
  "unverified",
  "unfinished",
]);
/** The index file is untrusted input: every field is checked, and paths stay in `directory`. */
function isRecentSummary(value: unknown, directory: string): value is RecentSummary {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.conversationId === "string" &&
    typeof v.path === "string" &&
    path.dirname(path.resolve(v.path)) === directory &&
    typeof v.preview === "string" &&
    (v.sessionLabel === undefined || v.sessionLabel === v.preview) &&
    typeof v.lastActiveMs === "number" &&
    // Required, so entries cached before it existed are parsed again once.
    typeof v.createdMs === "number" &&
    Number.isFinite(v.activeContextTokens) &&
    (v.recorded === null ||
      (typeof v.recorded === "object" &&
        "provider" in v.recorded &&
        typeof v.recorded.provider === "string" &&
        "model" in v.recorded &&
        typeof v.recorded.model === "string" &&
        "thinkingLevel" in v.recorded &&
        (v.recorded.thinkingLevel === null || typeof v.recorded.thinkingLevel === "string"))) &&
    typeof v.messageCount === "number" &&
    (v.recordedBranch === undefined || typeof v.recordedBranch === "string") &&
    (v.references === undefined ||
      (Array.isArray(v.references) &&
        v.references.length <= 64 &&
        v.references.every(Number.isSafeInteger))) &&
    (v.lastRun === undefined || LAST_RUNS.has(v.lastRun))
  );
}

/**
 * List the most recent Claude Code and Codex conversations for a project cwd.
 *
 * The project picker has always surfaced these stores (`discoverProjects`), so a
 * project can appear *because* it has Claude Code history — and then show an
 * empty session list, because that only read GG Coder's own directory. These
 * rows close that gap: each one points at the foreign transcript, tagged with
 * its `source`, and the host imports it on click.
 *
 * Cheap by construction: a transcript is only opened if its cwd matches, and
 * both the per-store file walk and the preview read are line-capped.
 */
export async function listForeignSessions(
  cwd: string,
  limit = 5,
  homeDir = os.homedir(),
): Promise<RecentSession[]> {
  const [claude, codex] = await Promise.all([
    listClaudeSessions(cwd, limit, homeDir),
    listCodexSessions(cwd, limit, homeDir),
  ]);
  return [...claude, ...codex]
    .sort((left, right) => right.lastActiveMs - left.lastActiveMs)
    .slice(0, limit);
}

/** A foreign row with its raw mtime, which the caller sorts on. */
type DatedForeignSession = RecentSession & { lastActiveMs: number };

async function listClaudeSessions(
  cwd: string,
  limit: number,
  homeDir: string,
): Promise<DatedForeignSession[]> {
  const projectsDir = path.join(homeDir, ".claude", "projects");
  if (!(await isDirectory(projectsDir))) return [];

  // Claude's directory encoding is ambiguous (every "/" becomes "-", colliding
  // with real dashes), so we cannot map cwd → directory. Instead walk the files
  // newest-first and keep the ones whose recorded cwd matches. A transcript
  // records the folder it started in, so temp folders' stores (often hundreds,
  // from evals and tests) can't hold a project's sessions and aren't walked.
  const target = path.resolve(stripExtendedLengthPrefix(cwd));
  const skipped = tempDirs()
    .filter((dir) => !isInside(target, dir))
    .map(claudeDirName);
  const files = await sharedJsonlFiles(projectsDir, 3, skipped);
  return collectMatchingForeignSessions(files, cwd, limit, "claude-code", claudeCwdExtractor);
}

async function listCodexSessions(
  cwd: string,
  limit: number,
  homeDir: string,
): Promise<DatedForeignSession[]> {
  const sessionsDir = path.join(homeDir, ".codex", "sessions");
  if (!(await isDirectory(sessionsDir))) return [];
  // Layout is YYYY/MM/DD/*.jsonl — depth 4 covers it.
  const files = await sharedJsonlFiles(sessionsDir, 4);
  return collectMatchingForeignSessions(files, cwd, limit, "codex", codexCwdExtractor);
}

// The sidebar lists every top project's sessions at once, and each listing
// scans the same foreign stores: they share one walk, and each transcript's
// recorded cwd and summary are kept while its mtime holds, instead of reading
// every transcript's head again for every project on every listing.
const walks = new Map<string, Promise<{ path: string; mtime: number }[]>>();
function sharedJsonlFiles(
  dir: string,
  maxDepth: number,
  /** Claude-named top-level stores to leave out, with any inside them. */
  skipped: readonly string[] = [],
): Promise<{ path: string; mtime: number }[]> {
  const key = [dir, maxDepth, ...skipped].join("\0");
  let walk = walks.get(key);
  if (!walk) {
    walk = (
      skipped.length > 0
        ? collectJsonlFilesExcept(dir, maxDepth, (entry) =>
            skipped.some((name) => isNamedUnder(entry, name, "-")),
          )
        : collectJsonlFiles(dir, maxDepth)
    ).finally(() => walks.delete(key));
    walks.set(key, walk);
  }
  // Each caller sorts its own copy.
  return walk.then((files) => [...files]);
}

/** {@link collectJsonlFiles}, leaving out the top-level folders `skip` names. */
async function collectJsonlFilesExcept(
  dir: string,
  maxDepth: number,
  skip: (entry: string) => boolean,
): Promise<{ path: string; mtime: number }[]> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const top = await mapConcurrent(
    entries.filter((e) => e.isFile() && e.name.endsWith(".jsonl")),
    async (e) => {
      const full = path.join(dir, e.name);
      try {
        return [{ path: full, mtime: (await fs.stat(full)).mtimeMs }];
      } catch {
        return [];
      }
    },
  );
  const nested = await mapConcurrent(
    entries.filter((e) => e.isDirectory() && !skip(e.name)),
    (e) => collectJsonlFiles(path.join(dir, e.name), maxDepth - 1),
  );
  return [...top.flat(), ...nested.flat()];
}

/** Claude Code's folder name for a cwd: every character but a letter or digit becomes "-". */
function claudeDirName(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, "-");
}

/** `entry` is the store of `name`'s folder or of a folder inside it. */
function isNamedUnder(entry: string, name: string, separator: string): boolean {
  return name.length > 0 && (entry === name || entry.startsWith(name + separator));
}

function isInside(target: string, dir: string): boolean {
  const relative = path.relative(dir, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/** The temp folder by every name it goes by. */
function tempDirs(): string[] {
  const roots = [os.tmpdir(), ...(process.platform === "win32" ? [] : ["/tmp"])];
  const all = roots.flatMap((root) => {
    try {
      return [path.resolve(root), path.resolve(realpathSync(root))];
    } catch {
      return [path.resolve(root)];
    }
  });
  return [...new Set(all)];
}

const foreignCwds = new Map<string, { mtime: number; cwd: string | null }>();
async function recordedCwd(
  file: { path: string; mtime: number },
  extractor: LineExtractor,
): Promise<string | null> {
  const known = foreignCwds.get(file.path);
  if (known && known.mtime === file.mtime) return known.cwd;
  const cwd = await readFirstFromFile(file.path, extractor);
  foreignCwds.set(file.path, { mtime: file.mtime, cwd });
  return cwd;
}

type ForeignSummary = Omit<RecentSession, "lastActiveDisplay">;
const foreignSummaries = new Map<string, { mtime: number; summary: ForeignSummary | null }>();
async function foreignSummary(
  file: { path: string; mtime: number },
  source: ProjectSource,
): Promise<ForeignSummary | null> {
  const known = foreignSummaries.get(file.path);
  if (known && known.mtime === file.mtime) return known.summary;
  const summary = await readForeignSessionSummary(file.path, source);
  foreignSummaries.set(file.path, { mtime: file.mtime, summary });
  return summary;
}

/**
 * Newest-first scan for transcripts belonging to `cwd`. Stops as soon as
 * `limit` matches are found so a large history costs only the files it reads.
 */
async function collectMatchingForeignSessions(
  files: { path: string; mtime: number }[],
  cwd: string,
  limit: number,
  source: ProjectSource,
  extractor: LineExtractor,
): Promise<DatedForeignSession[]> {
  if (files.length === 0) return [];
  files.sort((left, right) => right.mtime - left.mtime);
  const target = path.resolve(stripExtendedLengthPrefix(cwd));

  const out: DatedForeignSession[] = [];
  for (const file of files) {
    if (out.length >= limit) break;
    const recorded = await recordedCwd(file, extractor);
    if (!recorded) continue;
    if (path.resolve(stripExtendedLengthPrefix(recorded)) !== target) continue;

    const summary = await foreignSummary(file, source);
    if (!summary) continue;
    out.push({
      ...summary,
      lastActiveDisplay: formatRelativeTime(file.mtime),
      lastActiveMs: file.mtime,
    });
  }
  return out;
}

/**
 * Preview + message count for a foreign transcript, using the same parsers the
 * importer uses — so the row's title is exactly the title the imported session
 * ends up with (notably Cursor's `<user_query>` unwrapping).
 */
async function readForeignSessionSummary(
  file: string,
  source: ProjectSource,
): Promise<ForeignSummary | null> {
  let text: string;
  try {
    text = await fs.readFile(file, "utf-8");
  } catch {
    return null;
  }
  try {
    const parsed = parseForeignTranscript(text, source === "codex" ? "codex" : "claude");
    if (parsed.messages.length === 0) return null;
    return {
      id: path.basename(file).replace(/\.jsonl$/, ""),
      path: file,
      preview: parsed.preview ?? "(no prompt)",
      messageCount: parsed.messages.length,
      source,
    };
  } catch {
    // An unreadable transcript is skipped, never surfaced as a broken row.
    return null;
  }
}

interface ParsedRecentSession extends RecentSession {
  conversationId: string;
  /** The last message's time (else the header's), for ordering. */
  lastActiveMs: number;
  /** The header's time: when this file (the conversation's tip) was started. */
  createdMs: number;
}

/** Single-pass parse of one session file: identity + count + activity + preview. */
async function readSessionSummary(file: string): Promise<RecentSummary | null> {
  try {
    const { path: resolvedPath, stream, close } = await openSessionReadStream(file);
    const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
    let id = "";
    let conversationId = "";
    let messageCount = 0;
    let lastActivity = "";
    let created = "";
    let headerPreview = "";
    let preview = "";
    let previewAt = 0;
    let command: { at: number; text: string } | undefined;
    let label = "";
    let valid = false;
    // The run journal (session-manager's run_started / run_finished): how the
    // last run ended, for the sidebar's mark.
    let recordedBranch: string | undefined;
    const references = new Set<number>();
    const noteReference = (number: unknown) => {
      if (
        typeof number === "number" &&
        Number.isSafeInteger(number) &&
        number > 0 &&
        references.size < 64
      )
        references.add(number);
    };
    let lastRun: RecentSession["lastRun"];
    let openRun: number | null = null;
    const model = new SessionModelReader();
    let activeContextTokens = 0;
    let leaf: string | undefined;
    const branch = new Map<string, { parent?: string | null; tokens: number }>();

    try {
      for await (const line of rl) {
        if (!line) continue;
        try {
          const entry = JSON.parse(line) as {
            type?: string;
            id?: string;
            parentId?: string | null;
            leafId?: string | null;
            conversationId?: string;
            preview?: unknown;
            timestamp?: string;
            label?: unknown;
            message?: { role?: string; content?: unknown; provenance?: MessageProvenance };
            kind?: string;
            data?: {
              version?: number;
              generation?: number;
              outcome?: unknown;
              kind?: string;
              afterMessageCount?: number;
              data?: { command?: unknown; number?: unknown };
            };
          };
          if (!valid || entry.type !== "session") model.add(entry);
          if (!valid) {
            if (entry.type !== "session") return null;
            valid = true;
            if (typeof entry.leafId === "string" && entry.leafId) leaf = entry.leafId;
            id = entry.id ?? "";
            conversationId = entry.conversationId ?? id;
            if (typeof entry.preview === "string") {
              headerPreview = entry.preview.replace(/\s+/g, " ").trim().slice(0, 80);
            }
            if (entry.timestamp) {
              lastActivity = entry.timestamp;
              created = entry.timestamp;
            }
            continue;
          }
          const tokens =
            entry.type === "message" && entry.message && entry.message.role !== "system"
              ? estimateMessageTokens(entry.message as Message)
              : 0;
          if (!leaf) activeContextTokens += tokens;
          else if (entry.id) branch.set(entry.id, { parent: entry.parentId, tokens });
          if (entry.type === "custom" && entry.kind === CHECKOUT_RECORD_KIND) {
            recordedBranch = parseCheckoutRecord(entry.data)?.branch ?? recordedBranch;
          }
          if (entry.type === "custom" && entry.data?.version === 1) {
            if (entry.kind === "app_transcript_marker" && entry.data.kind === "pr_card")
              noteReference(entry.data.data?.number);
            // A command hint can be appended before or after the user message it names.
            if (
              entry.kind === "app_transcript_marker" &&
              entry.data.kind === "user_hint" &&
              typeof entry.data.afterMessageCount === "number" &&
              typeof entry.data.data?.command === "string" &&
              (!previewAt || entry.data.afterMessageCount === previewAt)
            ) {
              command = { at: entry.data.afterMessageCount, text: entry.data.data.command.trim() };
            }
            const generation = entry.data.generation;
            if (entry.kind === "run_started" && typeof generation === "number") {
              openRun = generation;
              lastRun = "unfinished";
            } else if (
              entry.kind === "run_finished" &&
              generation === openRun &&
              isRunOutcome(entry.data.outcome)
            ) {
              openRun = null;
              lastRun = entry.data.outcome;
            }
          } else if (
            entry.type === "label" &&
            typeof entry.label === "string" &&
            entry.label.trim()
          ) {
            label = Array.from(entry.label.replace(/\s+/g, " ").trim()).slice(0, 80).join("");
          } else if (entry.type === "message") {
            messageCount += 1;
            if (entry.timestamp) lastActivity = entry.timestamp;
            if (entry.message?.role === "user" && (!preview || references.size < 64)) {
              const text = getUserSessionPrompt(entry.message.content, entry.message.provenance);
              for (const m of (text ?? "")
                .slice(0, 8192)
                .matchAll(
                  /(?:#|github\.com\/[^/\s]+\/[^/\s]+\/(?:issues|pull)\/)([1-9]\d{0,9})\b/gi,
                ))
                noteReference(Number(m[1]));
              if (text && !preview) {
                previewAt = messageCount;
                preview = text.replace(/\s+/g, " ").trim().slice(0, 80);
              }
            }
          }
        } catch {
          // Skip malformed lines; archive migration preserves them byte-for-byte.
        }
      }
    } finally {
      // `return null` above exits mid-stream; close() destroys gunzip + source.
      rl.close();
      close();
    }
    // Follow only the active branch, retaining counts rather than whole messages.
    while (leaf) {
      const node = branch.get(leaf);
      if (!node) break;
      branch.delete(leaf);
      activeContextTokens += node.tokens;
      leaf = node.parent ?? undefined;
    }
    if (command?.at === previewAt && command.text) {
      preview = command.text.replace(/\s+/g, " ").slice(0, 80);
    }
    const prefs = model.result();
    return valid
      ? {
          id,
          recorded: prefs
            ? {
                provider: prefs.provider,
                model: prefs.model,
                thinkingLevel: prefs.thinkingLevel ?? null,
              }
            : null,
          activeContextTokens,
          conversationId: conversationId || id,
          path: resolvedPath,
          preview: label || headerPreview || preview,
          ...(label ? { sessionLabel: label } : {}),
          lastActiveMs: Date.parse(lastActivity) || 0,
          createdMs: Date.parse(created) || 0,
          messageCount,
          ...(recordedBranch ? { recordedBranch } : {}),
          ...(references.size ? { references: [...references] } : {}),
          ...(lastRun ? { lastRun } : {}),
        }
      : null;
  } catch {
    return null;
  }
}

const RUN_OUTCOMES: ReadonlySet<unknown> = new Set([
  "completed",
  "failed",
  "aborted",
  "unverified",
]);
function isRunOutcome(v: unknown): v is "completed" | "failed" | "aborted" | "unverified" {
  return RUN_OUTCOMES.has(v);
}
