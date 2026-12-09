import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import {
  detectLanguages,
  LANGUAGE_DISPLAY_NAMES,
  type LanguageId,
} from "@kenkaiiii/gg-engine/internal/core/language-detector.js";
import { stripAnsi } from "@kenkaiiii/gg-engine/internal/core/process-manager.js";
import {
  resolveShell,
  type ResolveShellOpts,
  type ShellResolution,
} from "@kenkaiiii/gg-engine/internal/core/shell.js";
import {
  detectBuildCommand,
  detectVerifyCommands,
  type VerifyCommand,
} from "@kenkaiiii/gg-engine/internal/core/verify-commands.js";
import { killProcessTree } from "@kenkaiiii/gg-engine/internal/utils/process.js";
import { FixAllGuardError } from "./fix-all-git.js";
import { lockfileSetup, resolveSetupCommand } from "./worktrees.js";

// Fix all runs the project's own checks itself after each fix: the agent saying they pass isn't
// enough to commit on. One command at a time, stopping at the first failure.

export const CHECK_TIMEOUT_MS = 15 * 60_000;
export const CHECK_TAIL_BYTES = 8 * 1024;
/** Raw output kept while a command runs; the tail is cut from this. */
const KEEP_BYTES = 64 * 1024;

/** A check, run in `dir` (relative to the root, forward slashes) when it belongs to a subproject. */
export interface FixCheck extends VerifyCommand {
  readonly dir?: string;
}

/** The command as shown and reported: where it runs, when that isn't the root. */
export const checkLabel = (c: FixCheck): string =>
  c.dir ? `${c.command} (in ${c.dir})` : c.command;

// ── Subprojects: their own checks, for the code under them ──

const SUBPROJECT_MANIFESTS = new Set([
  "package.json",
  "tsconfig.json",
  "Cargo.toml",
  "go.mod",
  "pyproject.toml",
  "Gemfile",
  "mix.exs",
  "composer.json",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
]);
/** Folders whose manifests aren't projects of this one. */
const NOT_SUBPROJECTS =
  /(^|\/)(node_modules|vendor|third_party|fixtures|__fixtures__|testdata)(\/|$)/;
const MAX_SUBPROJECTS = 12;

const EXT_LANGUAGE: ReadonlyMap<string, LanguageId> = new Map(
  (
    [
      ["typescript", [".ts", ".tsx", ".mts", ".cts"]],
      ["javascript", [".js", ".jsx", ".mjs", ".cjs"]],
      ["python", [".py"]],
      ["go", [".go"]],
      ["rust", [".rs"]],
      ["java", [".java"]],
      ["kotlin", [".kt", ".kts"]],
      ["csharp", [".cs"]],
      ["cpp", [".cpp", ".cc", ".cxx", ".hpp", ".hh"]],
      ["c", [".c", ".h"]],
      ["ruby", [".rb"]],
      ["php", [".php"]],
      ["swift", [".swift"]],
      ["scala", [".scala", ".sc"]],
      ["elixir", [".ex", ".exs"]],
      ["haskell", [".hs"]],
      ["ocaml", [".ml", ".mli"]],
      ["fsharp", [".fs", ".fsx"]],
      ["clojure", [".clj", ".cljs", ".cljc"]],
      ["dart", [".dart"]],
      ["lua", [".lua"]],
      ["zig", [".zig"]],
      ["sql", [".sql"]],
      ["bash", [".sh", ".bash"]],
      ["terraform", [".tf", ".tfvars"]],
    ] as const
  ).flatMap(([lang, exts]) => exts.map((e) => [e, lang] as const)),
);
/** TypeScript checks cover the JavaScript beside it, and the other way round. */
const family = (l: LanguageId | string): string => (l === "javascript" ? "typescript" : l);
const languageOf = (file: string): LanguageId | null =>
  EXT_LANGUAGE.get(path.extname(file).toLowerCase()) ?? null;
const within = (file: string, dir: string | undefined): boolean =>
  !dir || file === dir || file.startsWith(`${dir}/`);

async function trackedFiles(root: string): Promise<string[]> {
  try {
    const { stdout } = await promisify(execFile)("git", ["ls-files", "-z"], {
      cwd: root,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout.split("\0").filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * The project's checks: the root's, then each subproject's (a tracked manifest in a subfolder) for
 * the languages nothing above it checks yet. A package.json outside the root's workspace is a
 * project of its own: the root's JavaScript checks don't reach it, so it runs its own.
 * Throws a FixAllGuardError when there are none at all.
 */
export async function resolveFixChecks(cwd: string): Promise<FixCheck[]> {
  const commands: FixCheck[] = detectVerifyCommands(cwd, detectLanguages(cwd));
  const manifests = (await trackedFiles(cwd)).filter(
    (f) => f.includes("/") && SUBPROJECT_MANIFESTS.has(path.posix.basename(f)),
  );
  const dirs = [
    ...new Set(manifests.map((f) => path.posix.dirname(f)).filter((d) => !NOT_SUBPROJECTS.test(d))),
  ].sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  const packages = new Set(
    manifests.filter((f) => path.posix.basename(f) === "package.json").map(path.posix.dirname),
  );
  const workspace = workspaceDirs(cwd, workspacePatterns(cwd));
  const standalone = (dir: string): boolean =>
    packages.has(dir) && !workspace.some((w) => within(dir, w));
  let subprojects = 0;
  for (const dir of dirs) {
    if (subprojects >= MAX_SUBPROJECTS) break;
    const above = commands
      .filter((c) => within(dir, c.dir))
      .filter((c) => c.dir || !standalone(dir) || family(c.language) !== "typescript")
      .map((c) => family(c.language));
    const own = detectVerifyCommands(path.join(cwd, dir), detectLanguages(path.join(cwd, dir)))
      .filter((c) => !above.includes(family(c.language)))
      .map((c): FixCheck => ({ ...c, dir }));
    if (own.length === 0) continue;
    commands.push(...own);
    subprojects++;
  }
  if (commands.length === 0) {
    throw new FixAllGuardError(
      "No checks found for this project (no lint, typecheck or test command), so a fix couldn't be checked before it's committed.",
    );
  }
  return commands;
}

/**
 * What a fresh worktree runs before its first checks: the root's setup (`.gg/worktree.json`, else
 * its lockfile's install), then the install of each subproject with checks and a lockfile of its
 * own. Each runs like a check (label `setup`), in its folder.
 */
export async function resolveSetupSteps(
  root: string,
  checks: readonly FixCheck[],
): Promise<FixCheck[]> {
  const language = checks[0]?.language ?? "bash";
  const steps: FixCheck[] = [];
  const top = await resolveSetupCommand(root);
  if (top) steps.push({ label: "setup", command: top.command, language });
  const dirs = [...new Set(checks.flatMap((c) => (c.dir ? [c.dir] : [])))];
  for (const dir of dirs) {
    const own = lockfileSetup(path.join(root, dir));
    if (!own) continue;
    const of = checks.find((c) => c.dir === dir);
    steps.push({ label: "setup", command: own.command, language: of?.language ?? language, dir });
  }
  return steps;
}

/** The build a folder's checks may need first (its `build` script), run like a check, or null. */
export function resolveBuildStep(root: string, dir?: string): FixCheck | null {
  const folder = dir ? path.join(root, dir) : root;
  const command = detectBuildCommand(folder);
  if (!command) return null;
  const language = detectLanguages(folder).has("typescript") ? "typescript" : "javascript";
  return { label: "build", command, language, ...(dir ? { dir } : {}) };
}

/**
 * Whether the checks run on every one of these files: a source file needs a check for its language
 * in its folder or above; any other file, any check there.
 */
export function fixChecksCover(checks: readonly FixCheck[], files: readonly string[]): boolean {
  return files.every((raw) => {
    const file = raw.replace(/\\/g, "/");
    const lang = languageOf(file);
    return checks.some(
      (c) => within(file, c.dir) && (lang === null || family(c.language) === family(lang)),
    );
  });
}

/** What the uncovered files are, for the user: "Swift", "Swift and Kotlin". */
export function uncheckedKinds(checks: readonly FixCheck[], files: readonly string[]): string {
  const names = new Set<string>();
  for (const f of files) {
    if (fixChecksCover(checks, [f])) continue;
    const lang = languageOf(f);
    names.add(lang ? LANGUAGE_DISPLAY_NAMES[lang] : "other");
  }
  const list = [...names].sort();
  return list.length <= 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

// ── Scoping: a fix checks only the workspace packages it touched, and the ones that use them ──

interface WorkspacePackage {
  /** Relative to the root, forward slashes, no trailing slash. */
  readonly dir: string;
  readonly name: string | null;
  readonly deps: ReadonlySet<string>;
  readonly scripts: Readonly<Record<string, string>>;
}

const readJson = (file: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return typeof v === "object" && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

/** `packages:` from pnpm-workspace.yaml, or `workspaces` from package.json. */
function workspacePatterns(root: string): string[] {
  try {
    const yaml = fs.readFileSync(path.join(root, "pnpm-workspace.yaml"), "utf8");
    const out: string[] = [];
    let inList = false;
    for (const line of yaml.split(/\r?\n/)) {
      if (/^packages\s*:/.test(line)) {
        inList = true;
        continue;
      }
      if (inList) {
        const m = /^\s+-\s*["']?([^"'#]+?)["']?\s*(#.*)?$/.exec(line);
        if (m?.[1]) out.push(m[1].trim());
        else if (/^\S/.test(line)) break;
      }
    }
    if (out.length) return out;
  } catch {
    /* not pnpm */
  }
  const ws = readJson(path.join(root, "package.json"))?.workspaces;
  const list = Array.isArray(ws) ? ws : (ws as { packages?: unknown } | undefined)?.packages;
  return Array.isArray(list) ? list.filter((p): p is string => typeof p === "string") : [];
}

/** Workspace folders matching `dir`, `dir/*` or `dir/**` (three levels), minus `!` patterns. */
function workspaceDirs(root: string, patterns: readonly string[]): string[] {
  const found = new Set<string>();
  const hasManifest = (rel: string): boolean => fs.existsSync(path.join(root, rel, "package.json"));
  const children = (rel: string): string[] => {
    try {
      return fs
        .readdirSync(path.join(root, rel), { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name !== "node_modules" && !d.name.startsWith("."))
        .map((d) => (rel ? `${rel}/${d.name}` : d.name));
    } catch {
      return [];
    }
  };
  const walk = (rel: string, depth: number, into: string[]): void => {
    for (const c of children(rel)) {
      into.push(c);
      if (depth > 1) walk(c, depth - 1, into);
    }
  };
  const match = (pattern: string): string[] => {
    const p = pattern.replace(/^\.\//, "").replace(/\/+$/, "");
    if (p.endsWith("/**")) {
      const out: string[] = [];
      walk(p.slice(0, -3), 3, out);
      return out;
    }
    if (p.endsWith("/*")) return children(p.slice(0, -2));
    return p.includes("*") ? [] : [p];
  };
  for (const p of patterns.filter((x) => !x.startsWith("!"))) {
    for (const d of match(p)) if (hasManifest(d)) found.add(d);
  }
  for (const p of patterns.filter((x) => x.startsWith("!"))) {
    for (const d of match(p.slice(1))) found.delete(d);
  }
  return [...found];
}

function readWorkspace(root: string): WorkspacePackage[] {
  return workspaceDirs(root, workspacePatterns(root)).map((dir) => {
    const pkg = readJson(path.join(root, dir, "package.json")) ?? {};
    const deps = new Set<string>();
    for (const field of [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ]) {
      const v = pkg[field];
      if (v && typeof v === "object") for (const k of Object.keys(v)) deps.add(k);
    }
    const scripts = (pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {}) as Record<
      string,
      string
    >;
    return { dir, name: typeof pkg.name === "string" ? pkg.name : null, deps, scripts };
  });
}

/** The root script only fans the same script out to every package (`pnpm -r test`, `npm test -ws`). */
function fansOut(runner: string, script: string, body: string | undefined): boolean {
  if (!body) return false;
  const s = script.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const b = body.trim();
  if (runner === "pnpm") return new RegExp(`^pnpm (-r|--recursive)( run)? ${s}$`).test(b);
  if (runner === "npm") {
    return new RegExp(`^npm (run )?${s} (--workspaces|-ws)( --if-present)?$`).test(b);
  }
  return false;
}

const SCOPED_LABELS = new Set(["typecheck", "test"]);
const quote = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`;

/**
 * The checks for one fix: in a pnpm or npm workspace whose root typecheck and test scripts just run
 * every package's own, those two run only in the packages the fix changed plus every package that
 * depends on them (directly or not). Lint and format run as they are. Anything else (a change
 * outside every package, a root script doing more, other tools) keeps the full checks.
 */
export function scopeFixChecks(
  root: string,
  commands: readonly FixCheck[],
  changed: readonly string[],
): FixCheck[] {
  if (changed.length === 0) return [...commands];
  const rootScripts = (readJson(path.join(root, "package.json"))?.scripts ?? {}) as Record<
    string,
    string
  >;
  let pkgs: WorkspacePackage[] | null = null;
  const affected = (): WorkspacePackage[] | null => {
    pkgs ??= readWorkspace(root);
    if (pkgs.length === 0) return null;
    const hit = new Set<WorkspacePackage>();
    for (const file of changed) {
      const f = file.replace(/\\/g, "/");
      const owner = pkgs
        .filter((p) => f === p.dir || f.startsWith(`${p.dir}/`))
        .sort((a, b) => b.dir.length - a.dir.length)[0];
      if (!owner) return null;
      hit.add(owner);
    }
    // Every package that uses an affected one is affected too.
    for (let grew = true; grew;) {
      grew = false;
      for (const p of pkgs) {
        if (hit.has(p)) continue;
        if ([...hit].some((h) => h.name !== null && p.deps.has(h.name))) {
          hit.add(p);
          grew = true;
        }
      }
    }
    return [...hit];
  };
  return commands.flatMap((cmd): FixCheck[] => {
    // A subproject's checks run when the fix changed something in it.
    if (cmd.dir) {
      const dir = cmd.dir;
      return changed.some((f) => within(f.replace(/\\/g, "/"), dir)) ? [cmd] : [];
    }
    if (!SCOPED_LABELS.has(cmd.label)) return [cmd];
    const m = /^(pnpm|npm) (?:run )?([\w:.-]+)$/.exec(cmd.command.trim());
    if (!m?.[1] || !m[2]) return [cmd];
    const [, runner, script] = m as unknown as [string, string, string];
    if (!fansOut(runner, script, rootScripts[script])) return [cmd];
    const hit = affected();
    if (!hit) return [cmd];
    const targets = hit.filter((p) => typeof p.scripts[script] === "string");
    // None of the touched packages has this check: there's nothing of it to run.
    if (targets.length === 0) return [];
    const command =
      runner === "pnpm"
        ? `pnpm ${targets.map((p) => `--filter ${quote(p.name ?? `./${p.dir}`)}`).join(" ")} run ${script}`
        : `npm run ${script} ${targets.map((p) => `--workspace=${quote(p.dir)}`).join(" ")}`;
    return [{ ...cmd, command }];
  });
}

export type CheckResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly command: string;
      /** The last of its output, colour codes removed. */
      readonly tail: string;
      readonly timedOut: boolean;
      readonly aborted: boolean;
    };

export interface RunChecksOptions {
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  /** Told before each command starts: its place in the list, and the command. */
  readonly onCommand?: (index: number, command: VerifyCommand) => void;
  readonly shell?: ResolveShellOpts;
}

/** The executable and args one check runs as (Git Bash, bash, or the `cmd` fallback on Windows). */
export function checkSpawn(command: string, opts?: ResolveShellOpts): ShellResolution {
  return resolveShell(command, opts);
}

/** The last `max` bytes of `text`, starting on a whole line where it can. */
export function outputTail(text: string, max = CHECK_TAIL_BYTES): string {
  const clean = stripAnsi(text).replace(/\r\n?/g, "\n").trimEnd();
  if (Buffer.byteLength(clean) <= max) return clean;
  const cut = Buffer.from(clean).subarray(-max).toString("utf8");
  const nl = cut.indexOf("\n");
  return nl >= 0 && nl < cut.length - 1 ? cut.slice(nl + 1) : cut;
}

function runOne(
  cwd: string,
  command: string,
  opts: RunChecksOptions,
): Promise<{ code: number | null; output: string; timedOut: boolean; aborted: boolean }> {
  return new Promise((resolve) => {
    const shell = checkSpawn(command, opts.shell);
    let output = "";
    let timedOut = false;
    let aborted = false;
    const child = spawn(shell.file, shell.args, {
      cwd,
      // Its own process group, so a timeout or Stop takes the whole tree down.
      detached: process.platform !== "win32",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      // Watch-mode runners (vitest, jest) exit under CI; colour only adds noise.
      env: { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1" },
    });
    const take = (chunk: Buffer): void => {
      output += chunk.toString("utf8");
      if (output.length > KEEP_BYTES * 2) output = output.slice(-KEEP_BYTES);
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    const kill = (): void => {
      if (child.pid !== undefined && child.exitCode === null) killProcessTree(child.pid);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, opts.timeoutMs ?? CHECK_TIMEOUT_MS);
    const onAbort = (): void => {
      aborted = true;
      kill();
    };
    if (opts.signal?.aborted) onAbort();
    else opts.signal?.addEventListener("abort", onAbort, { once: true });
    const done = (code: number | null): void => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve({ code, output, timedOut, aborted });
    };
    child.on("error", (error) => {
      output += `\n${error.message}`;
      done(null);
    });
    child.on("close", (code) => done(code));
  });
}

/** Run each check in order; the first failure ends it. */
export async function runFixChecks(
  cwd: string,
  commands: readonly FixCheck[],
  opts: RunChecksOptions = {},
): Promise<CheckResult> {
  for (const [index, check] of commands.entries()) {
    const command = checkLabel(check);
    if (opts.signal?.aborted) {
      return { ok: false, command, tail: "", timedOut: false, aborted: true };
    }
    opts.onCommand?.(index, check);
    const r = await runOne(check.dir ? path.join(cwd, check.dir) : cwd, check.command, opts);
    if (r.code === 0 && !r.timedOut && !r.aborted) continue;
    const note = r.timedOut
      ? `\n(stopped after ${Math.round((opts.timeoutMs ?? CHECK_TIMEOUT_MS) / 1000)}s)`
      : "";
    return {
      ok: false,
      command,
      tail: outputTail(r.output + note),
      timedOut: r.timedOut,
      aborted: r.aborted,
    };
  }
  return { ok: true };
}
