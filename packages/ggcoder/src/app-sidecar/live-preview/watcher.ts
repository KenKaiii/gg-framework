// Watches a previewed project for source changes, so the preview can refresh
// itself. Only source and asset files count: a dev server's own logs, caches
// and databases change constantly and would otherwise reload the page forever.
import fs from "node:fs";
import path from "node:path";

/** Folders whose contents never change what the preview shows (or change on every build). */
export const SKIPPED_DIRS = new Set([
  ".git",
  "node_modules",
  ".gg",
  "target",
  ".next",
  ".turbo",
  ".cache",
  ".venv",
  "__pycache__",
  "coverage",
  ".svelte-kit",
  ".nuxt",
  ".vite",
  ".parcel-cache",
  ".angular",
  ".dart_tool",
  ".gradle",
  ".build",
  "build",
  "DerivedData",
  "Pods",
]);

/** File types whose change can change what the preview shows. */
export const WATCHED_EXTENSIONS = new Set(
  (
    "html htm css scss sass less styl js jsx mjs cjs ts tsx mts cts vue svelte astro json md mdx " +
    "svg png jpg jpeg gif webp avif ico woff woff2 ttf otf xml yaml yml toml txt " +
    "py rb php erb ejs hbs handlebars liquid njk twig pug jinja j2 ex exs heex eex go rs elm cs cshtml razor " +
    "swift kt kts java dart m mm h c cc cpp hpp xib storyboard plist strings gradle properties qml ui"
  )
    .split(" ")
    .map((e) => `.${e}`),
);

export const SETTLE_MS = 200;

/** Whether a changed path (relative to its watched root) can change the preview. */
export function isWatchedPath(relative: string): boolean {
  const parts = relative.split(/[\\/]+/).filter(Boolean);
  if (parts.length === 0) return false;
  for (const dir of parts.slice(0, -1)) if (SKIPPED_DIRS.has(dir)) return false;
  const name = parts[parts.length - 1]!;
  return WATCHED_EXTENSIONS.has(path.extname(name).toLowerCase());
}

/**
 * Roots worth their own watcher: a root inside another one is already seen
 * through it, unless it sits under a skipped folder there (a served `build/`).
 */
export function distinctRoots(roots: readonly string[]): string[] {
  const resolved = [...new Set(roots.map((r) => path.resolve(r)))];
  return resolved.filter(
    (root) =>
      !resolved.some((outer) => {
        if (outer === root) return false;
        const rel = path.relative(outer, root);
        if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return false;
        return !rel.split(/[\\/]+/).some((d) => SKIPPED_DIRS.has(d));
      }),
  );
}

export interface ProjectWatcher {
  close: () => void;
}

/** Linux watches folder by folder: past this many, the rest go unwatched. */
export const MAX_LINUX_DIRS = 4000;

type Watch = (rel: string) => void;

/**
 * Linux's recursive watch adds a watch to every folder, node_modules included,
 * and runs out of inotify watches on big projects. Watch the kept folders
 * one by one instead, adding new ones as they appear.
 */
function watchTreeByFolder(root: string, onPath: Watch, onError: (err: unknown) => void) {
  const watchers = new Map<string, fs.FSWatcher>();
  // `found`: the folder appeared after start, so files may have landed before its watch did.
  const add = (dir: string, found = false) => {
    if (watchers.has(dir) || watchers.size >= MAX_LINUX_DIRS) return;
    let w: fs.FSWatcher;
    try {
      w = fs.watch(dir, { persistent: false }, (_event, name) => {
        if (!name) return;
        const full = path.join(dir, name.toString());
        onPath(path.relative(root, full));
        if (!SKIPPED_DIRS.has(name.toString()) && !watchers.has(full)) {
          try {
            if (fs.statSync(full).isDirectory()) add(full, true);
          } catch {
            /* removed again already */
          }
        }
      });
    } catch (err) {
      onError(err);
      return;
    }
    w.on("error", () => {
      w.close();
      watchers.delete(dir);
    });
    watchers.set(dir, w);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIPPED_DIRS.has(e.name)) add(full, found);
      } else if (found) onPath(path.relative(root, full));
    }
  };
  add(root);
  return { close: () => [...watchers.values()].forEach((w) => w.close()) };
}

export interface WatchProjectOptions {
  settleMs?: number;
  /** Watch folder by folder (the Linux way) on any platform. */
  byFolder?: boolean;
  log?: (message: string, fields?: Record<string, string>) => void;
}

/**
 * Calls `onChange` with the changed files (absolute paths) once edits have
 * been quiet for `settleMs`, so a multi-file edit counts as one change.
 * `since` is when the first of them was seen (epoch ms).
 */
export function watchProject(
  roots: readonly string[],
  onChange: (files: string[], since: number) => void,
  opts: WatchProjectOptions = {},
): ProjectWatcher {
  const settleMs = opts.settleMs ?? SETTLE_MS;
  const pending = new Set<string>();
  let since = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  const watchers: Array<{ close: () => void }> = [];

  const flush = () => {
    timer = null;
    if (closed || pending.size === 0) return;
    const files = [...pending];
    pending.clear();
    try {
      onChange(files, since);
    } catch (err) {
      opts.log?.("live preview change handler failed", { message: String(err) });
    }
  };

  for (const root of distinctRoots(roots)) {
    const seen = (rel: string) => {
      if (closed || !isWatchedPath(rel)) return;
      if (pending.size === 0) since = Date.now();
      pending.add(path.join(root, rel));
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, settleMs);
    };
    if (opts.byFolder ?? process.platform === "linux") {
      watchers.push(
        watchTreeByFolder(root, seen, (err) =>
          opts.log?.("live preview can't watch a folder", { root, message: String(err) }),
        ),
      );
      continue;
    }
    let watcher: fs.FSWatcher;
    try {
      watcher = fs.watch(root, { recursive: true, persistent: false }, (_event, filename) => {
        if (filename) seen(filename.toString());
      });
    } catch (err) {
      opts.log?.("live preview can't watch a folder", { root, message: String(err) });
      continue;
    }
    // Windows reports EPERM when a watched folder is deleted: stop that one quietly.
    watcher.on("error", (err) => {
      opts.log?.("live preview watcher stopped", { root, message: String(err) });
      watcher.close();
    });
    watchers.push(watcher);
  }

  return {
    close: () => {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      pending.clear();
      for (const w of watchers) w.close();
    },
  };
}
