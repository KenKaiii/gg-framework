import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { log } from "@kenkaiiii/gg-core";
import type { FeatureMapSnapshot } from "@kenkaiiii/gg-protocol";
import {
  buildFeatureMapSnapshot,
  createDepSizer,
  emptyFeatureMapSnapshot,
  HISTORY_KINDS,
} from "@kenkaiiii/gg-engine/internal/core/feature-map-checks.js";
import {
  readFeatureMapManifest,
  type FeatureMapManifest,
} from "@kenkaiiii/gg-engine/internal/core/feature-map-manifest.js";
import {
  featureMapBuildPrompt,
  featureMapExplainPrompt,
} from "@kenkaiiii/gg-engine/internal/core/feature-map-prompt.js";
import {
  createLogReader,
  readProjectRules,
  ruleChecks,
} from "@kenkaiiii/gg-engine/internal/core/feature-map-rules.js";
import { createFeatureMapScanner } from "@kenkaiiii/gg-engine/internal/core/feature-map-scan.js";
import { retryWindowsReplace } from "@kenkaiiii/gg-engine/internal/core/session-storage.js";
import { runBackgroundGit } from "@kenkaiiii/gg-engine/internal/utils/git.js";

// Keeps each project's Feature map current while agents work. Shared per project, so two windows
// on one repo scan it once. Tool events only queue work: re-checks run debounced and one at a
// time, after the write has landed, and only the files that changed are read again.

export const RECHECK_DEBOUNCE_MS = 800;
/**
 * How long a project's map is kept after its last window leaves it. Switching
 * sessions releases and re-acquires it; without this every return re-ran the
 * full check (it parses the whole project) on top of the session's own load.
 */
export const RELEASE_KEEP_MS = 5 * 60_000;
/** An action nobody followed up within this long stops waiting for its files to change. */
const ADDRESS_WAIT_MS = 7 * 86_400_000;

type Mode = "touch" | "sweep" | "full";
const RANK: Readonly<Record<Mode, number>> = { touch: 0, sweep: 1, full: 2 };

interface Addressed {
  /** When the action was sent to the agent, ms. */
  readonly requestedAt: number;
  readonly files: readonly string[];
  /** When its files changed after that; history from before then no longer counts. */
  clearedAt: number | null;
}

export interface FeatureMapHandle {
  /** The current map; checks the project first if it hasn't been yet. */
  snapshot(): Promise<FeatureMapSnapshot>;
  noteToolStart(toolCallId: string, name: string, args: unknown): void;
  noteToolEnd(toolCallId: string, isError: boolean): void;
  /** A run ended: re-list the files and re-read history. */
  runEnded(): void;
  /** Re-check everything now (after any check in flight) and return the new map. */
  refresh(): Promise<FeatureMapSnapshot>;
  /** An action was sent to the agent: its history findings clear once its files change. */
  act(featureId: string, actionId: string): Promise<boolean>;
  release(): void;
}

export interface FeatureMapWatch {
  acquire(cwd: string, onChange: (snapshot: FeatureMapSnapshot) => void): FeatureMapHandle;
  /** Projects being watched. */
  size(): number;
}

/** Tools that change files, across GG's own and Claude Code's names. */
export const isWriteTool = (name: string): boolean =>
  /^(write|edit|multi_?edit|notebook_?edit|str_replace_based_edit_tool)$/i.test(name);

/** Every file path in a write or edit tool's arguments. */
export function writePaths(args: unknown): string[] {
  const out = new Set<string>();
  const visit = (v: unknown, depth: number): void => {
    if (depth > 3 || typeof v !== "object" || v === null) return;
    if (Array.isArray(v)) {
      for (const item of v) visit(item, depth + 1);
      return;
    }
    const o = v as Record<string, unknown>;
    for (const key of ["file_path", "path", "notebook_path"]) {
      const p = o[key];
      if (typeof p === "string" && p) out.add(p);
    }
    for (const key of ["edits", "files"]) visit(o[key], depth + 1);
  };
  visit(args, 0);
  return [...out];
}

const sameMap = (a: FeatureMapSnapshot | null, b: FeatureMapSnapshot): boolean =>
  a !== null && JSON.stringify({ ...a, checkedAt: "" }) === JSON.stringify({ ...b, checkedAt: "" });

export function createFeatureMapWatch(options: {
  /** Where addressed actions are kept (`~/.gg/feature-maps`). */
  readonly stateDir: string;
  readonly debounceMs?: number;
  /** How long a released project's map is kept (see {@link RELEASE_KEEP_MS}). */
  readonly keepMs?: number;
  readonly now?: () => Date;
}): FeatureMapWatch {
  const now = options.now ?? (() => new Date());
  const debounceMs = options.debounceMs ?? RECHECK_DEBOUNCE_MS;
  const keepMs = options.keepMs ?? RELEASE_KEEP_MS;
  const entries = new Map<string, ReturnType<typeof createEntry>>();
  /** Released projects waiting out {@link keepMs} before they're dropped. */
  const dropping = new Map<string, ReturnType<typeof setTimeout>>();

  function createEntry(cwd: string) {
    const scanner = createFeatureMapScanner();
    const depSize = createDepSizer();
    const readLog = createLogReader();
    const listeners = new Set<(snapshot: FeatureMapSnapshot) => void>();
    let root: string | null = null;
    let current: FeatureMapSnapshot | null = null;
    let manifest: FeatureMapManifest | null = null;
    let scanned = false;
    let addressed: Map<string, Addressed> | null = null;
    let pending: { mode: Mode; paths: Set<string> } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running: Promise<FeatureMapSnapshot> | null = null;
    let stopped = false;

    const stateFile = (): string =>
      path.join(
        options.stateDir,
        `${createHash("sha256")
          .update(root ?? cwd)
          .digest("hex")
          .slice(0, 16)}.json`,
      );

    async function loadAddressed(): Promise<Map<string, Addressed>> {
      if (addressed) return addressed;
      const map = new Map<string, Addressed>();
      try {
        const raw = JSON.parse(await fs.readFile(stateFile(), "utf8")) as {
          actions?: Record<string, Addressed>;
        };
        for (const [id, a] of Object.entries(raw.actions ?? {})) {
          if (typeof a?.requestedAt !== "number" || !Array.isArray(a.files)) continue;
          map.set(id, {
            requestedAt: a.requestedAt,
            files: a.files.filter((f): f is string => typeof f === "string"),
            clearedAt: typeof a.clearedAt === "number" ? a.clearedAt : null,
          });
        }
      } catch {
        // None yet, or unreadable: start clean.
      }
      addressed = map;
      return map;
    }

    async function saveAddressed(): Promise<void> {
      if (!addressed) return;
      const file = stateFile();
      const tmp = `${file}.${randomUUID()}.tmp`;
      try {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(
          tmp,
          JSON.stringify({ version: 1, actions: Object.fromEntries(addressed) }),
        );
        await retryWindowsReplace(() => fs.rename(tmp, file));
      } catch (error) {
        await fs.rm(tmp, { force: true }).catch(() => {});
        log("WARN", "feature-map", "could not save addressed actions", { error: String(error) });
      }
    }

    async function findRoot(): Promise<string | null> {
      if (root) return root;
      try {
        const { stdout } = await runBackgroundGit(["rev-parse", "--show-toplevel"], { cwd });
        root = stdout.trim() ? path.resolve(stdout.trim()) : null;
      } catch {
        root = null;
      }
      return root;
    }

    async function check(mode: Mode, paths: readonly string[]): Promise<FeatureMapSnapshot> {
      const started = performance.now();
      const at = now();
      const top = await findRoot();
      const rules = top ? await readProjectRules(top) : [];
      if (!top)
        return emptyFeatureMapSnapshot(
          "unavailable",
          at,
          featureMapBuildPrompt({}),
          "This folder isn't a Git repository, so there's no file list or history to map.",
        );
      const read = await readFeatureMapManifest(top);
      // A broken file is usually the agent mid-write: keep the last good list until it's whole.
      if (read?.ok) manifest = read.value;
      else if (read === null) manifest = null;
      if (!manifest) return emptyFeatureMapSnapshot("none", at, featureMapBuildPrompt({ rules }));
      const buildPrompt = featureMapBuildPrompt({ rules, update: true });

      const result =
        !scanned || mode === "full"
          ? await scanner.scan(cwd)
          : mode === "sweep"
            ? await scanner.sweep()
            : await scanner.touch(paths);
      if (!result.ok) return emptyFeatureMapSnapshot("unavailable", at, buildPrompt, result.reason);
      if (mode === "full" && scanned) await scanner.refreshHistory();
      scanned = true;

      const marks = await loadAddressed();
      let dirty = false;
      for (const [id, a] of marks) {
        if (a.clearedAt === null) {
          if (a.files.some((f) => (result.model.files.get(f)?.mtimeMs ?? 0) > a.requestedAt)) {
            a.clearedAt = at.getTime();
            dirty = true;
          } else if (at.getTime() - a.requestedAt > ADDRESS_WAIT_MS) {
            marks.delete(id);
            dirty = true;
          }
        }
      }
      if (dirty) await saveAddressed();

      const logRule = rules.find((r) => r.id === "log");
      const logGroups = logRule?.names[0] ? await readLog(logRule.names[0], at.getTime()) : [];
      const snap = await buildFeatureMapSnapshot({
        model: result.model,
        manifest,
        now: at,
        evidenceSince: (id) => marks.get(id)?.clearedAt ?? 0,
        depSize,
        ruleActions: (ctx) => ruleChecks(ctx, rules, logGroups),
        rules: rules.map((r) => r.line),
        explain: featureMapExplainPrompt,
        buildPrompt,
      });
      log("INFO", "feature-map", "checked", {
        mode,
        ms: String(Math.round(performance.now() - started)),
        files: String(snap.scanned),
        reads: String(scanner.reads),
      });
      return snap;
    }

    function publish(snap: FeatureMapSnapshot): FeatureMapSnapshot {
      if (stopped) return snap;
      const changed = !sameMap(current, snap);
      current = snap;
      if (changed) for (const fn of [...listeners]) fn(snap);
      return snap;
    }

    /** One check at a time; work queued meanwhile runs right after. */
    function runNow(mode: Mode, paths: readonly string[]): Promise<FeatureMapSnapshot> {
      const go = (): Promise<FeatureMapSnapshot> =>
        check(mode, paths)
          .catch((error: unknown) => {
            log("WARN", "feature-map", "check failed", { error: String(error) });
            return (
              current ??
              emptyFeatureMapSnapshot(
                "unavailable",
                now(),
                featureMapBuildPrompt({}),
                "The map couldn't be checked.",
              )
            );
          })
          .then(publish);
      const next = running ? running.then(go, go) : go();
      running = next;
      void next.finally(() => {
        if (running === next) running = null;
      });
      return next;
    }

    function queue(mode: Mode, paths: readonly string[] = []): void {
      if (stopped || current === null || current.state === "unavailable") return;
      if (!pending) pending = { mode, paths: new Set() };
      if (RANK[mode] > RANK[pending.mode]) pending.mode = mode;
      for (const p of paths) pending.paths.add(p);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const job = pending;
        pending = null;
        if (job) void runNow(job.mode, [...job.paths]);
      }, debounceMs);
    }

    return {
      listeners,
      snapshot(): Promise<FeatureMapSnapshot> {
        if (running) return running;
        if (current && current.state !== "none") return Promise.resolve(current);
        return runNow("full", []);
      },
      queue,
      refresh(): Promise<FeatureMapSnapshot> {
        if (stopped) return Promise.resolve(current ?? emptyFeatureMapSnapshot("none", now(), ""));
        // The full check covers whatever was waiting on the debounce.
        if (timer) clearTimeout(timer);
        timer = null;
        pending = null;
        return runNow("full", []);
      },
      async act(featureId: string, actionId: string): Promise<boolean> {
        const feature = current?.features.find((f) => f.id === featureId);
        const found = feature?.actions.find((a) => a.id === actionId);
        if (!found) return false;
        if (!HISTORY_KINDS.has(found.kind)) return true;
        const marks = await loadAddressed();
        marks.set(actionId, {
          requestedAt: now().getTime(),
          files: [...found.files],
          clearedAt: null,
        });
        await saveAddressed();
        return true;
      },
      stop(): void {
        stopped = true;
        if (timer) clearTimeout(timer);
      },
    };
  }

  return {
    size: () => [...entries.values()].filter((e) => e.listeners.size > 0).length,
    acquire(cwd, onChange) {
      const key = path.resolve(cwd);
      let entry = entries.get(key);
      const kept = dropping.get(key);
      if (kept) {
        clearTimeout(kept);
        dropping.delete(key);
        // Files may have changed while nobody watched: the cheap re-check catches up.
        entry?.queue("sweep");
      }
      if (!entry) {
        entry = createEntry(key);
        entries.set(key, entry);
      }
      const shared = entry;
      shared.listeners.add(onChange);
      const writes = new Map<string, string[]>();
      const tools = new Map<string, string>();
      let released = false;
      return {
        snapshot: () => shared.snapshot(),
        noteToolStart(id, name, args) {
          tools.set(id, name);
          if (isWriteTool(name)) {
            const paths = writePaths(args);
            if (paths.length) writes.set(id, paths);
          }
        },
        noteToolEnd(id, isError) {
          const name = tools.get(id);
          tools.delete(id);
          const paths = writes.get(id);
          writes.delete(id);
          if (paths && !isError) shared.queue("touch", paths);
          else if (name === "bash") shared.queue("sweep");
        },
        runEnded: () => shared.queue("full"),
        refresh: () => shared.refresh(),
        act: (featureId, actionId) => shared.act(featureId, actionId),
        release() {
          if (released) return;
          released = true;
          shared.listeners.delete(onChange);
          if (shared.listeners.size > 0 || entries.get(key) !== shared) return;
          const drop = (): void => {
            dropping.delete(key);
            if (shared.listeners.size > 0 || entries.get(key) !== shared) return;
            shared.stop();
            entries.delete(key);
          };
          if (keepMs <= 0) return drop();
          const timer = setTimeout(drop, keepMs);
          timer.unref?.();
          dropping.set(key, timer);
        },
      };
    },
  };
}
