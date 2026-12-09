import fs from "node:fs/promises";
import path from "node:path";
import { setImmediate as nextTick } from "node:timers/promises";
import type {
  FeatureMapAction,
  FeatureMapFeature,
  FeatureMapKind,
  FeatureMapSnapshot,
} from "@kenkaiiii/gg-protocol";
import type { FeatureMapManifest } from "./feature-map-manifest.js";
import {
  assignFeatures,
  COPY_WINDOW,
  fileHistory,
  resolveImport,
  UNCHARTED,
  type Assignment,
  type CssRule,
  type FileFacts,
  type ProjectModel,
} from "./feature-map-scan.js";
import { isTestPath } from "./source-paths.js";

// The general checks: they run on any project, from the facts the scanner cached. Each finding is
// one action: a button label, the evidence, and the exact request the agent runs. Project-specific
// rules live in feature-map-rules.ts and only run when the project's CLAUDE.md (or AGENTS.md) states them.

export const DONE =
  "Done when the project's own checks (typecheck, lint, tests) pass and the Feature map no longer flags it.";
// A file past ESLint's usual range (max-lines defaults to 300; 100–500 is the common advice).
export const SPLIT_LINES = 600;
// Branches in one function: McCabe and NIST say 10, NASA and SonarQube 15.
export const COMPLEX_BRANCHES = 15;
export const MAX_ACTIONS = 30;
export const MAX_PATHS = 60;
// Code a package loads from its entry, before minifying: roughly 200 KB once minified.
const HEAVY_DEP_BYTES = 512 * 1024;

/** Findings read from history: they clear once an action on them changed their files. */
export const HISTORY_KINDS: ReadonlySet<FeatureMapKind> = new Set([
  "fragile",
  "coupled",
  "prompt",
  "errors",
]);

export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;
const list = (xs: readonly string[], max = 2): string =>
  `${xs.slice(0, max).join(", ")}${xs.length > max ? ` +${xs.length - max}` : ""}`;
const base = (rel: string): string => rel.slice(rel.lastIndexOf("/") + 1);
const num = (v: number): string => v.toLocaleString("en");
const short = (ms: number): string =>
  new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export interface CheckContext {
  readonly model: ProjectModel;
  readonly manifest: FeatureMapManifest;
  readonly assignment: Assignment;
  readonly now: number;
  /** Only history newer than this (ms) counts for an action id; 0 counts all of it. */
  readonly evidenceSince: (actionId: string) => number;
  /** Owner id → display name. */
  readonly nameOf: (ownerId: string) => string;
  /** Measured sizes of single-use dependencies, by `pkgDir|dep`. */
  readonly depSizes: ReadonlyMap<string, number>;
}

export function action(
  kind: FeatureMapKind,
  id: string,
  weight: number,
  subject: string,
  label: string,
  why: string,
  ask: string,
  files: readonly string[],
): FeatureMapAction {
  return { id: `${kind}:${id}`, kind, weight, subject, label, why, ask, files, rule: null };
}

/** The nearest folder above a file with a package.json ("" for the root). */
export function packageDirs(model: ProjectModel): (rel: string) => string {
  const dirs = [...model.files.keys()]
    .filter((rel) => base(rel) === "package.json")
    .map((rel) => path.posix.dirname(rel))
    .map((d) => (d === "." ? "" : d))
    .sort((a, b) => b.length - a.length);
  return (rel) => dirs.find((d) => d === "" || rel.startsWith(`${d}/`)) ?? "";
}

const bareSpecifier = (spec: string): string | null => {
  if (spec.startsWith(".") || spec.startsWith("/") || spec.startsWith("node:")) return null;
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? null);
};

/** Single-use dependencies worth measuring on disk: `pkgDir|dep` → [the one importer]. */
export function singleUseDeps(model: ProjectModel): Map<string, string> {
  const pkgOf = packageDirs(model);
  const importers = new Map<string, Set<string>>();
  for (const [rel, f] of model.files) {
    if (f.lang !== "js" || isTestPath(rel)) continue;
    const dir = pkgOf(rel);
    const deps = model.files.get(dir ? `${dir}/package.json` : "package.json")?.deps;
    if (!deps) continue;
    for (const spec of f.imports) {
      const dep = bareSpecifier(spec);
      if (!dep || !deps.includes(dep)) continue;
      const key = `${dir}|${dep}`;
      const set = importers.get(key) ?? new Set();
      set.add(rel);
      importers.set(key, set);
    }
  }
  const out = new Map<string, string>();
  for (const [key, set] of importers) if (set.size === 1) out.set(key, [...set][0] ?? "");
  return out;
}

/** A cached, bounded measure of an installed dependency's size on disk. */
const ENTRY_CONDITIONS = ["import", "module", "default", "browser", "require", "node"];

/** The file a package.json's `exports`/`module`/`main` points at for `import pkg`. */
export function packageEntry(pkg: Record<string, unknown>): string {
  const pick = (v: unknown): string | null => {
    if (typeof v === "string") return v;
    if (Array.isArray(v)) {
      for (const x of v) {
        const e = pick(x);
        if (e) return e;
      }
      return null;
    }
    if (!v || typeof v !== "object") return null;
    const o = v as Record<string, unknown>;
    if ("." in o) return pick(o["."]);
    for (const c of ENTRY_CONDITIONS) {
      const e = c in o ? pick(o[c]) : null;
      if (e) return e;
    }
    return null;
  };
  return pick(pkg.exports) ?? pick(pkg.module) ?? pick(pkg.main) ?? "index.js";
}

// Static imports only: an `import()` is a lazy chunk, not part of the first load.
const STATIC_SPEC = /(?:\bfrom\s*|\brequire\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"']+)["']/g;

/**
 * Bytes of code a dependency loads: its entry file and everything it statically imports from its
 * own files, as a bundler would pull in (before minifying). Not its size on disk, which counts
 * type files, source maps, docs and duplicate builds.
 */
export function createDepSizer(): (root: string, key: string) => Promise<number> {
  const cache = new Map<string, number>();
  return async (root, key) => {
    const hit = cache.get(`${root}|${key}`);
    if (hit !== undefined) return hit;
    const [dir = "", dep = ""] = key.split("|");
    let total = 0;
    try {
      const home = await fs.realpath(path.join(root, dir, "node_modules", dep));
      const pkg = JSON.parse(await fs.readFile(path.join(home, "package.json"), "utf8")) as Record<
        string,
        unknown
      >;
      const resolve = async (spec: string, from: string): Promise<string | null> => {
        const at = path.resolve(from, spec);
        if (!at.startsWith(home)) return null;
        for (const c of [at, `${at}.js`, `${at}.mjs`, `${at}.cjs`, path.join(at, "index.js")]) {
          const st = await fs.stat(c).catch(() => null);
          if (st?.isFile()) return c;
        }
        return null;
      };
      const first = await resolve(packageEntry(pkg), home);
      const seen = new Set<string>();
      const queue = first ? [first] : [];
      while (queue.length && seen.size < 3_000) {
        const file = queue.shift() ?? "";
        if (seen.has(file)) continue;
        seen.add(file);
        const text = await fs.readFile(file, "utf8").catch(() => "");
        total += Buffer.byteLength(text);
        for (const m of text.matchAll(STATIC_SPEC)) {
          const next = await resolve(m[1] ?? "", path.dirname(file));
          if (next && !seen.has(next)) queue.push(next);
        }
        if (seen.size % 50 === 0) await nextTick();
      }
    } catch {
      total = 0;
    }
    cache.set(`${root}|${key}`, total);
    return total;
  };
}

const size = (bytes: number): string =>
  bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;

// ── Project-wide indexes, built once per check ─────────────────────────────

interface Indexes {
  readonly pkgOf: (rel: string) => string;
  readonly hasTest: (rel: string) => boolean | null;
  /** Code a test can load and is worth testing: not a config, and imported by other code. */
  readonly testable: (rel: string) => boolean;
  /** A package's published entry or a framework's convention file: its exports are public. */
  readonly published: (rel: string) => boolean;
  readonly usedElsewhere: (name: string, rel: string) => boolean;
  readonly copied: (rel: string) => { other: string; lines: number; line: number } | null;
  readonly helpers: ReadonlyMap<string, readonly string[]>;
  readonly rules: readonly (CssRule & { readonly file: string })[];
  readonly lightSelectors: ReadonlySet<string>;
  /** An outline reset with a `:focus-visible` rule for one of its classes or its own selector. */
  readonly hasRing: (r: CssRule) => boolean;
  readonly usersOf: ReadonlyMap<string, readonly string[]>;
  readonly tokens: ReadonlySet<string>;
  readonly pauseVar: string | null;
  readonly components: ReadonlySet<string>;
  /** `pkgDir|dep` → the one file that imports it. */
  readonly singleUser: ReadonlyMap<string, string>;
}

// Files a framework or tool loads by name, so nothing imports them: routes, pages, configs, stories.
const FRAMEWORK_ENTRY =
  /(?:^|\/)(?:app\/(?:.*\/)?(?:page|layout|template|loading|error|global-error|not-found|default|route|head|opengraph-image|twitter-image|icon|apple-icon|sitemap|robots|manifest)|pages\/.+|routes\/.+|(?:middleware|instrumentation)|[\w.-]+\.config|[\w.-]+\.stories)\.[cm]?[jt]sx?$/;

const bare = (sel: string): string =>
  sel
    .replace(/:root\[data-theme="(light|dark)"\]\s*/g, "")
    .replace(/\s+/g, " ")
    .trim();

function buildIndexes(ctx: CheckContext): Indexes {
  const { model, assignment } = ctx;
  const pkgOf = packageDirs(model);
  const files = [...model.files];
  const mapped = (rel: string): boolean => assignment.owners.has(rel);

  const stems = new Map<string, Set<string>>();
  for (const [rel, f] of files) {
    if (!f.testStems.length && !(f.lang === "js" && isTestPath(rel))) continue;
    const set = stems.get(pkgOf(rel)) ?? new Set();
    for (const s of f.testStems) set.add(s);
    // `gate.test.ts` covers `gate.ts` even when it reaches it through another module or as text.
    if (f.lang === "js")
      set.add(
        base(rel)
          .replace(/\.(?:test|spec)(?=\.[^.]+$)/, "")
          .replace(/\.[^.]+$/, ""),
      );
    stems.set(pkgOf(rel), set);
  }
  const hasTest = (rel: string): boolean | null => {
    const f = model.files.get(rel);
    if (!f || f.lang === "css" || f.lang === "other") return null;
    if (f.lang === "rs") return f.hasTestModule;
    const stem = base(rel).replace(/\.[^.]+$/, "");
    return stems.get(pkgOf(rel))?.has(stem) ?? false;
  };

  // Files other code imports. An alias (`@/lib/x`) can't be resolved here, so its name counts.
  const imported = new Set<string>();
  const aliasStems = new Set<string>();
  for (const [rel, f] of files) {
    if (f.lang !== "js" || isTestPath(rel)) continue;
    for (const spec of f.imports) {
      const to = resolveImport(rel, spec, model.files);
      if (to) imported.add(to);
      else if (!spec.startsWith(".")) aliasStems.add(base(spec).replace(/\.[^.]+$/, ""));
    }
  }
  const testable = (rel: string): boolean => {
    if (/\.config\.[cm]?[jt]sx?$/.test(rel)) return false;
    if (model.files.get(rel)?.lang !== "js") return true;
    // Nothing imports an entry point: loading it starts the app, so a test can't.
    return imported.has(rel) || aliasStems.has(base(rel).replace(/\.[^.]+$/, ""));
  };

  // What each package publishes, as source paths: `./dist/x.js` may be built from `src/x.ts`.
  const publishedStems = new Map<string, { exact: Set<string>; prefixes: string[] }>();
  for (const [rel, f] of files) {
    if (!f.entries?.length) continue;
    const dir = path.posix.dirname(rel) === "." ? "" : path.posix.dirname(rel);
    const exact = new Set<string>();
    const prefixes: string[] = [];
    for (const raw of f.entries) {
      const e = path.posix.normalize(raw.replace(/^\.\//, ""));
      const stem = e.replace(/(\.d)?\.[cm]?[jt]sx?$/, "");
      for (const s of [stem, stem.replace(/^(dist|lib|build|out|esm|cjs|es)\//, "src/")]) {
        if (s.includes("*")) prefixes.push(s.slice(0, s.indexOf("*")));
        else exact.add(s);
      }
    }
    publishedStems.set(dir, { exact, prefixes });
  }
  const published = (rel: string): boolean => {
    if (FRAMEWORK_ENTRY.test(rel)) return true;
    const dir = pkgOf(rel);
    const p = publishedStems.get(dir);
    if (!p) return false;
    const own = (dir ? rel.slice(dir.length + 1) : rel).replace(/\.[cm]?[jt]sx?$/, "");
    return p.exact.has(own) || p.prefixes.some((x) => own.startsWith(x));
  };

  // Who names each exported name: the first two files are enough to know "someone else".
  const wanted = new Map<string, string[]>();
  for (const [rel, f] of files) if (mapped(rel)) for (const n of f.exports) wanted.set(n, []);
  for (const [rel, f] of files) {
    if (!f.idents) continue;
    for (const w of f.idents) {
      const at = wanted.get(w);
      if (at && at.length < 2) at.push(rel);
    }
  }
  const usedElsewhere = (name: string, rel: string): boolean =>
    (wanted.get(name) ?? []).some((p) => p !== rel);

  const windows = new Map<string, [string, number][]>();
  const linesOf = new Map<string, readonly (readonly [string, number])[]>();
  for (const [rel, f] of files) {
    if (!mapped(rel) || !f.windows.length) continue;
    linesOf.set(rel, f.windows);
    f.windows.forEach(([key], i) => {
      const at = windows.get(key);
      if (!at) windows.set(key, [[rel, i]]);
      else if (at.length < 4 && !at.some(([q]) => q === rel)) at.push([rel, i]);
    });
  }
  const copied = (rel: string): { other: string; lines: number; line: number } | null => {
    const mine = linesOf.get(rel);
    if (!mine) return null;
    const hits = new Map<string, number[]>();
    mine.forEach(([key], i) => {
      for (const [q] of windows.get(key) ?? [])
        if (q !== rel) hits.set(q, [...(hits.get(q) ?? []), i]);
    });
    let best: { other: string; lines: number; line: number } | null = null;
    for (const [q, starts] of hits) {
      const covered = new Set(
        starts.flatMap((s) => Array.from({ length: COPY_WINDOW }, (_, k) => s + k)),
      );
      if (!best || covered.size > best.lines)
        best = { other: q, lines: covered.size, line: mine[starts[0] ?? 0]?.[1] ?? 0 };
    }
    return best;
  };

  const helpers = new Map<string, string[]>();
  for (const [rel, f] of files) {
    // Bridge files name their wrappers after what they call, and benchmarks copy on purpose.
    if (!mapped(rel) || f.wrappers.length || /benchmark/i.test(rel)) continue;
    for (const n of f.helpers) helpers.set(n, [...(helpers.get(n) ?? []), rel]);
  }

  const rules: (CssRule & { file: string })[] = [];
  const tokens = new Set<string>();
  let pauseVar: string | null = null;
  for (const [rel, f] of files) {
    if (!f.css || !mapped(rel)) continue;
    for (const r of f.css) rules.push({ ...r, file: rel });
    for (const t of f.tokens) tokens.add(t);
    pauseVar ??= f.pauseVars[0] ?? null;
  }
  const cssClasses = new Set(rules.flatMap((r) => r.classes));
  const usersOf = new Map<string, string[]>();
  for (const [rel, f] of files) {
    if (!f.ui || !mapped(rel)) continue;
    for (const c of f.ui.classes)
      if (cssClasses.has(c)) usersOf.set(c, [...(usersOf.get(c) ?? []), rel]);
  }
  const lightSelectors = new Set(
    rules.filter((r) => r.light).flatMap((r) => r.selector.split(",").map(bare)),
  );
  const rings = rules.filter((r) => r.selector.includes(":focus-visible"));
  const ringClasses = new Set(rings.flatMap((r) => r.classes));
  const ringSelectors = new Set(
    rings.flatMap((r) => r.selector.split(",").map((p) => bare(p.replace(/:focus-visible/g, "")))),
  );
  const hasRing = (r: CssRule): boolean =>
    r.classes.some((c) => ringClasses.has(c)) ||
    r.selector.split(",").every((p) => ringSelectors.has(bare(p)));
  const components = new Set(
    [...model.files.keys()]
      .filter((rel) => /\.(tsx|jsx)$/.test(rel))
      .map((rel) => base(rel).replace(/\.[^.]+$/, "")),
  );
  return {
    pkgOf,
    hasTest,
    testable,
    published,
    usedElsewhere,
    copied,
    helpers,
    rules,
    lightSelectors,
    hasRing,
    usersOf,
    tokens,
    pauseVar,
    components,
    singleUser: singleUseDeps(model),
  };
}

// ── Per-owner checks ────────────────────────────────────────────────────────

function fileChecks(ctx: CheckContext, ix: Indexes, rel: string, f: FileFacts): FeatureMapAction[] {
  const acts: FeatureMapAction[] = [];
  const nm = base(rel);
  if (f.isData) return acts;
  if (f.lang !== "css" && f.loc >= SPLIT_LINES)
    acts.push(
      action(
        "split",
        rel,
        60,
        nm,
        `Split ${nm}`,
        `${num(f.loc)} lines`,
        `Split \`${rel}\` (${num(f.loc)} lines) into smaller modules along its natural seams. Measure it first and propose the pieces before moving code. Keep behaviour and public exports identical. ${DONE}`,
        [rel],
      ),
    );
  if (f.branches >= COMPLEX_BRANCHES)
    acts.push(
      action(
        "complex",
        rel,
        55,
        `${f.worstFn}()`,
        `Simplify ${f.worstFn}()`,
        `${f.branches} branches in one function`,
        `\`${f.worstFn}\` in \`${rel}\` (line ${f.worstLine}) makes ${f.branches} decisions (if, loops, cases, ternaries, &&, ||, ??), past the usual limit of ${COMPLEX_BRANCHES} for one function. Simplify it: pull each separate job into its own named function, return early instead of nesting, and replace long if/else chains with a lookup where it fits. Keep its behaviour identical, and cover the paths you touch with tests. ${DONE}`,
        [rel],
      ),
    );

  const history = ctx.model.history;
  const fragileId = `fragile:${rel}`;
  const fh = fileHistory(history, rel, ctx.now, ctx.evidenceSince(fragileId));
  if (fh && fh.fixes90 >= 6 && fh.fixes90 / Math.max(1, fh.changes90) >= 0.35)
    acts.push(
      action(
        "fragile",
        rel,
        80,
        nm,
        `Find the root cause in ${nm}`,
        `${fh.fixes90} of ${fh.changes90} recent changes were fixes`,
        `\`${rel}\` needed ${fh.fixes90} fixes in the last 90 days (out of ${fh.changes90} changes). Read those fix commits (\`git log --since=90.days -i --grep='^fix' -- ${rel}\`), find what they have in common, and fix that root cause instead of another symptom. Add a regression test for it. ${DONE}`,
        [rel],
      ),
    );

  const all = fileHistory(history, rel, ctx.now);
  if (ix.hasTest(rel) === false && all && all.recent >= 4 && ix.testable(rel))
    acts.push(
      action(
        "untested",
        rel,
        70,
        nm,
        `Add tests for ${nm}`,
        `${all.recent} changes this month, no tests`,
        `\`${rel}\` changed ${all.recent} times in the last 30 days and has no test file. Add a focused test file next to it covering the paths those recent commits touched, following the conventions of the nearest existing tests. ${DONE}`,
        [rel],
      ),
    );

  if (history && (f.prompty || f.modelIds.length)) {
    const promptId = `prompt:${rel}`;
    // The commit date: a fresh clone's mtimes say nothing about when the text was written.
    const edited = all ? Date.parse(all.last) : 0;
    const after = Math.max(edited, ctx.evidenceSince(promptId));
    const launches = [...history.modelsFirstSeen]
      .filter(([, at]) => at > after)
      .sort((a, b) => b[1] - a[1]);
    if (edited && launches.length)
      acts.push(
        action(
          "prompt",
          rel,
          40,
          nm,
          `Recheck ${nm} for newer models`,
          `edited ${short(edited)} · ${plural(launches.length, "newer model")} since`,
          `\`${rel}\` holds prompt or model-specific text last edited ${new Date(edited).toISOString().slice(0, 10)}. Since then ${launches.map(([m]) => m).join(", ")} started working on this project. Reread it for today's models: drop workarounds for weaknesses newer models no longer have, soften over-insistent wording, and remove instructions they follow by default. Show the diff with a reason per change before editing. ${DONE}`,
          [rel],
        ),
      );
  }

  if (f.todos)
    acts.push(
      action(
        "todo",
        rel,
        20,
        nm,
        `Clear ${plural(f.todos, "TODO")} in ${nm}`,
        "left in the code",
        `Go through the ${plural(f.todos, "TODO/FIXME/HACK comment")} in \`${rel}\`. Do the ones that are small and safe, and for the rest say what each needs. ${DONE}`,
        [rel],
      ),
    );
  return acts;
}

function ownerChecks(
  ctx: CheckContext,
  ix: Indexes,
  ownerId: string,
  paths: readonly string[],
): FeatureMapAction[] {
  const { model } = ctx;
  const acts: FeatureMapAction[] = [];
  const name = ctx.nameOf(ownerId);
  const facts = (rel: string): FileFacts | undefined => model.files.get(rel);
  for (const rel of paths) {
    const f = facts(rel);
    if (f) acts.push(...fileChecks(ctx, ix, rel, f));
  }

  // Dead code: exports nobody else names. What a package publishes, and the files a framework
  // loads by name, are public on purpose.
  const unused = paths
    .filter((rel) => !/(^|\/)(index|main)\.[cm]?[jt]sx?$/.test(rel) && !ix.published(rel))
    .map((rel) => ({
      rel,
      names: (facts(rel)?.exports ?? []).filter((n) => !ix.usedElsewhere(n, rel)),
    }))
    .filter((u) => u.names.length);
  const names = unused.flatMap((u) => u.names);
  if (names.length)
    acts.push(
      action(
        "unused",
        ownerId,
        30,
        plural(names.length, "unused export"),
        `Remove ${plural(names.length, "unused export")}`,
        list(names),
        `These exports in ${name} aren't named in any other file:\n${unused.map((u) => `- \`${u.rel}\`: ${u.names.join(", ")}`).join("\n")}\nConfirm each is truly unused (dynamic imports, string lookups), then delete it, or drop the \`export\` keyword if its own file still uses it. ${DONE}`,
        unused.map((u) => u.rel),
      ),
    );

  // Copy-paste: the same 10+ lines living in another file.
  const dupes = paths
    .map((rel) => ({ rel, d: ix.copied(rel) }))
    .filter(
      (x): x is { rel: string; d: { other: string; lines: number; line: number } } =>
        x.d !== null && x.d.lines >= 12,
    )
    .sort((a, b) => b.d.lines - a.d.lines);
  const top = dupes[0];
  if (top)
    acts.push(
      action(
        "copied",
        top.rel,
        45,
        base(top.rel),
        `Merge the copy in ${base(top.rel)}`,
        `${top.d.lines} lines also in ${base(top.d.other)}`,
        `\`${top.rel}\` (from line ${top.d.line}) shares ${top.d.lines} lines with \`${top.d.other}\`${
          dupes.length > 1
            ? `, and ${dupes.length - 1} more file(s) here have copies too (${dupes
                .slice(1, 4)
                .map((x) => `\`${x.rel}\` ↔ \`${x.d.other}\``)
                .join(", ")})`
            : ""
        }. Pull the shared part into one helper both use, keeping behaviour identical. ${DONE}`,
        [top.rel, top.d.other],
      ),
    );

  // Same job, two ways: a helper written again in the same package.
  const mine = new Set(paths);
  const twice = [...ix.helpers]
    .map(([n, ps]) => {
      const own = ps.find((p) => mine.has(p));
      return [n, own ? [...new Set(ps.filter((q) => ix.pkgOf(q) === ix.pkgOf(own)))] : []] as const;
    })
    .filter(([, ps]) => ps.length > 1);
  const first = twice[0];
  if (first)
    acts.push(
      action(
        "twice",
        ownerId,
        35,
        `${first[0]}()${twice.length > 1 ? ` +${twice.length - 1}` : ""}`,
        "Keep one version of each helper",
        `also defined in ${base(first[1].find((p) => !mine.has(p)) ?? first[1][1] ?? "")}`,
        `These helpers are written more than once:\n${twice
          .slice(0, 10)
          .map(([n, ps]) => `- \`${n}\`: ${ps.map((p) => `\`${p}\``).join(", ")}`)
          .join(
            "\n",
          )}\nCompare each pair; if they do the same job, keep one shared version and import it. If they differ on purpose, rename one so the difference is clear. ${DONE}`,
        [...new Set(twice.flatMap(([, ps]) => ps))],
      ),
    );

  // Heavy dependency: a big package one file uses.
  for (const [key, bytes] of ctx.depSizes) {
    const [dir = "", dep = ""] = key.split("|");
    const user = ix.singleUser.get(key);
    if (!user || !mine.has(user) || bytes < HEAVY_DEP_BYTES) continue;
    const loads = size(bytes);
    acts.push(
      action(
        "heavydep",
        key,
        28,
        dep,
        `Check if ${dep} is worth it`,
        `loads ${loads}, used only in ${base(user)}`,
        `\`${dep}\` loads ${loads} of its own code (its entry and what that imports, before minifying) and only \`${user}\` imports it${dir ? ` (in ${dir})` : ""}. Check what it's used for; if a few lines or something already installed can do the job, replace it and remove the dependency. If it's worth it, say why. ${DONE}`,
        [user],
      ),
    );
  }

  acts.push(...styleChecks(ix, ownerId, name, paths, facts));
  return acts;
}

function styleChecks(
  ix: Indexes,
  ownerId: string,
  name: string,
  paths: readonly string[],
  facts: (rel: string) => FileFacts | undefined,
): FeatureMapAction[] {
  const acts: FeatureMapAction[] = [];
  const mine = new Set(paths);
  const ui = paths.filter((rel) => facts(rel)?.ui);
  // A feature owns a class when only its own files use it; shared classes belong to the shared component.
  const owned = new Set(
    ui
      .flatMap((rel) => facts(rel)?.ui?.classes ?? [])
      .filter((c) => (ix.usersOf.get(c) ?? []).every((u) => mine.has(u)) && ix.usersOf.has(c)),
  );
  const myRules = ix.rules.filter((r) => mine.has(r.file) || r.classes.some((c) => owned.has(c)));
  const where = (r: { file: string; line: number }): string => `${base(r.file)}:${r.line}`;

  const spread = [...owned]
    .map((c) => ({
      c,
      files: [...new Set(ix.rules.filter((r) => r.targets.includes(c)).map((r) => r.file))],
    }))
    .filter((x) => x.files.length >= 3)
    .sort((a, b) => b.files.length - a.files.length);
  const s0 = spread[0];
  if (s0)
    acts.push(
      action(
        "spread",
        ownerId,
        55,
        `.${s0.c}${spread.length > 1 ? ` +${spread.length - 1}` : ""}`,
        `Merge the styles for .${s0.c}`,
        `styled in ${s0.files.length} files: ${list(s0.files.map(base), 3)}`,
        `These classes are styled in three or more stylesheets, so rules override each other and fixes land in the wrong file:\n${spread.map((x) => `- \`.${x.c}\`: ${x.files.join(", ")}`).join("\n")}\nMerge each into one place, keeping how it looks identical in every theme. ${DONE}`,
        [...new Set(spread.flatMap((x) => x.files))],
      ),
    );

  // Light mode: only for projects that have one.
  if (ix.lightSelectors.size) {
    const unpaired = myRules.filter(
      (r) =>
        !r.light &&
        r.literalColor &&
        !r.selector.split(",").some((sel) => ix.lightSelectors.has(bare(sel))),
    );
    if (unpaired.length)
      acts.push(
        action(
          "lightmode",
          ownerId,
          65,
          plural(unpaired.length, "fixed colour"),
          "Check these colours in light mode",
          `${plural(unpaired.length, "rule")} with no light-mode version`,
          `These rules set a fixed colour and have no light-theme version, so they may be unreadable in light mode:\n${unpaired
            .slice(0, 12)
            .map((r) => `- ${r.file}:${r.line} \`${r.selector.split(",")[0]}\``)
            .join(
              "\n",
            )}\nFor each, use a theme token or add the light-theme rule, then check it in both themes. ${DONE}`,
          [...new Set(unpaired.map((r) => r.file))],
        ),
      );
  }

  // Off-theme sizes: only the kinds the project has tokens for.
  const raw = { font: 0, radius: 0, space: 0 };
  for (const r of myRules) {
    if (ix.tokens.has("--fs-")) raw.font += r.rawFont;
    if (ix.tokens.has("--radius-")) raw.radius += r.rawRadius;
    if (ix.tokens.has("--space-")) raw.space += r.rawSpace;
  }
  const rawN = raw.font + raw.radius + raw.space;
  if (rawN >= 3)
    acts.push(
      action(
        "offtheme",
        ownerId,
        30,
        plural(rawN, "fixed size"),
        "Use the theme's sizes",
        [
          raw.font && plural(raw.font, "font size"),
          raw.radius && plural(raw.radius, "corner"),
          raw.space && `${raw.space} spacing`,
        ]
          .filter(Boolean)
          .join(" · "),
        `${name}'s styles hard-code ${rawN} sizes the theme has tokens for (${raw.font} font sizes, ${raw.radius} corner radii, ${raw.space} spacing values). Swap each for the nearest \`--fs-*\`, \`--radius-*\` or \`--space-*\` token, without changing how it looks by more than a pixel. ${DONE}`,
        [
          ...new Set(
            myRules.filter((r) => r.rawFont + r.rawRadius + r.rawSpace).map((r) => r.file),
          ),
        ],
      ),
    );

  const z = myRules.filter((r) => r.rawZ);
  const imp = myRules.filter((r) => r.important);
  if (z.length + imp.length >= 2)
    acts.push(
      action(
        "layering",
        ownerId,
        25,
        plural(z.length + imp.length, "override"),
        "Remove layering hacks",
        [z.length && `${z.length} raw z-index`, imp.length && `${imp.length} !important`]
          .filter(Boolean)
          .join(" · "),
        `${[...z, ...imp].map(where).join(", ")} use raw z-index numbers or !important. ${ix.tokens.has("--z-") ? "Use the `--z-*` tokens" : "Use named layers"} and fix the selector order instead, so layers stay predictable. ${DONE}`,
        [...new Set([...z, ...imp].map((r) => r.file))],
      ),
    );

  const loops = myRules.filter((r) => r.endless);
  // A timer gated by an imported module that watches page visibility (a shared motion hook) pauses.
  const known = { has: (rel: string) => facts(rel) !== undefined };
  const pausedByImport = (rel: string): boolean =>
    (facts(rel)?.imports ?? []).some((spec) => {
      const to = resolveImport(rel, spec, known);
      return to !== null && Boolean(facts(to)?.idents?.has("visibilitychange"));
    });
  const timers = ui.filter((rel) => facts(rel)?.ui?.intervalNoPause && !pausedByImport(rel));
  if (loops.length || timers.length) {
    const lead = loops[0];
    acts.push(
      action(
        "atrest",
        ownerId,
        60,
        lead ? plural(loops.length, "endless animation") : base(timers[0] ?? ""),
        "Pause it when nothing is happening",
        [
          loops.length &&
            `${plural(loops.length, "animation")} never ${loops.length === 1 ? "pauses" : "pause"}`,
          timers.length &&
            `${plural(timers.length, "timer")} ${timers.length === 1 ? "runs" : "run"} while hidden`,
        ]
          .filter(Boolean)
          .join(" · "),
        `These keep using CPU when nothing is happening:\n${loops.map((r) => `- ${r.file}:${r.line} \`${r.selector.split(",")[0]}\` loops forever${ix.pauseVar ? ` without \`animation-play-state: var(${ix.pauseVar}, running)\`` : " with no pause"}`).join("\n")}${timers.map((p) => `\n- \`${p}\` runs setInterval with no pause while the window is hidden`).join("")}\n${ix.pauseVar ? `Hook each into the project's pause switch (${ix.pauseVar})` : "Pause each when the window is hidden or the user prefers reduced motion"}, so they stop when idle. ${DONE}`,
        [...new Set([...loops.map((r) => r.file), ...timers])],
      ),
    );
  }

  // Hand-built parts, for shared components this project actually has.
  const SHARED: readonly [RegExp, string][] = [
    [/\bmodal\b/, "Modal"],
    [/\b(popover|pop-panel)\b/, "FloatingSurface"],
    [/\bbadge\b/, "Badge"],
    [/\bdropdown-menu\b/, "Dropdown"],
  ];
  const rolled: { rel: string; comp: string }[] = [];
  for (const rel of ui) {
    const u = facts(rel)?.ui;
    if (!u) continue;
    const classes = u.literalClasses.join(" ");
    for (const [re, comp] of SHARED)
      if (
        ix.components.has(comp) &&
        re.test(classes) &&
        base(rel).replace(/\.[^.]+$/, "") !== comp &&
        !u.importedNames.includes(comp)
      )
        rolled.push({ rel, comp });
  }
  const r0 = rolled[0];
  if (r0)
    acts.push(
      action(
        "handrolled",
        ownerId,
        50,
        base(r0.rel),
        `Use the shared ${r0.comp}`,
        `${list([...new Set(rolled.map((r) => r.comp))])} built by hand`,
        `${rolled.map((r) => `\`${r.rel}\` builds its own ${r.comp.toLowerCase()} instead of using the shared \`${r.comp}\``).join("; ")}. Switch to the shared component so it looks and behaves like the rest of the app (focus, Escape, animation, theme). ${DONE}`,
        [...new Set(rolled.map((r) => r.rel))],
      ),
    );

  const inline = ui.filter((rel) => (facts(rel)?.ui?.inlineStyles ?? 0) > 0);
  const inlineN = inline.reduce((n, rel) => n + (facts(rel)?.ui?.inlineStyles ?? 0), 0);
  if (inlineN >= 2)
    acts.push(
      action(
        "inline",
        ownerId,
        20,
        plural(inlineN, "inline style"),
        "Move inline styles to CSS",
        `in ${list(inline.map(base))}`,
        `${plural(inlineN, "inline style")} in ${inline.map((p) => `\`${p}\``).join(", ")} set colours or spacing. Move them into the stylesheet with theme tokens; keep only dynamic values (sizes, positions, CSS variables) inline. ${DONE}`,
        inline,
      ),
    );

  const unnamed = ui.filter((rel) => (facts(rel)?.ui?.unnamedButtons ?? 0) > 0);
  const unnamedN = unnamed.reduce((n, rel) => n + (facts(rel)?.ui?.unnamedButtons ?? 0), 0);
  const noRing = myRules.filter((r) => r.outlineNone && !ix.hasRing(r));
  if (unnamedN || noRing.length)
    acts.push(
      action(
        "a11y",
        ownerId,
        70,
        unnamedN ? plural(unnamedN, "unnamed button") : plural(noRing.length, "hidden focus ring"),
        "Fix for keyboard and screen readers",
        [
          unnamedN && `${plural(unnamedN, "icon button")} with no label`,
          noRing.length &&
            `${plural(noRing.length, "rule")} ${noRing.length === 1 ? "hides" : "hide"} the focus ring`,
        ]
          .filter(Boolean)
          .join(" · "),
        `${unnamedN ? `Icon-only buttons with no accessible name in ${unnamed.map((p) => `\`${p}\``).join(", ")}: add an aria-label (and a title for the tooltip). ` : ""}${noRing.length ? `Rules that remove the outline with no :focus-visible replacement: ${noRing.map(where).join(", ")}; add a visible focus ring. ` : ""}${DONE}`,
        [...new Set([...unnamed, ...noRing.map((r) => r.file)])],
      ),
    );

  const voice = ui.flatMap((rel) => (facts(rel)?.ui?.jargon ?? []).map((s) => ({ rel, s })));
  const v0 = voice[0];
  if (v0)
    acts.push(
      action(
        "voice",
        ownerId,
        22,
        `"${v0.s.length > 32 ? `${v0.s.slice(0, 31)}…` : v0.s}"`,
        "Reword for users",
        voice.length > 1 ? `+${voice.length - 1} more like it` : "a placeholder value on screen",
        `On-screen text that shows a placeholder value (undefined, null, NaN, [object Object]) instead of words:\n${voice
          .slice(0, 12)
          .map((v) => `- \`${v.rel}\`: "${v.s}"`)
          .join(
            "\n",
          )}\nFind where each value comes from and show real words, or nothing, when it's missing. ${DONE}`,
        [...new Set(voice.map((v) => v.rel))],
      ),
    );
  return acts;
}

/** Files that change together across features: the link the code doesn't show. */
function couplingChecks(ctx: CheckContext): Map<string, FeatureMapAction[]> {
  const out = new Map<string, FeatureMapAction[]>();
  const history = ctx.model.history;
  if (!history) return out;
  const owner = (rel: string): string | undefined => {
    const o = ctx.assignment.owners.get(rel);
    return o && !o.startsWith("hub:") && o !== UNCHARTED ? o : undefined;
  };
  const count = (since: number) => {
    const pairs = new Map<string, number>();
    const solo = new Map<string, number>();
    for (const k of history.commits) {
      if (k.at <= since) continue;
      const mine = k.files.filter((f) => owner(f));
      for (const a of mine) {
        solo.set(a, (solo.get(a) ?? 0) + 1);
        for (const b of mine)
          if (a < b && owner(a) !== owner(b))
            pairs.set(`${a}|${b}`, (pairs.get(`${a}|${b}`) ?? 0) + 1);
      }
    }
    return { pairs, solo };
  };
  const all = count(0);
  const seen = new Set<string>();
  for (const [key] of [...all.pairs].sort((x, y) => y[1] - x[1])) {
    const id = `coupled:${key}`;
    const since = ctx.evidenceSince(id);
    const { pairs, solo } = since ? count(since) : all;
    const n = pairs.get(key) ?? 0;
    const [a = "", b = ""] = key.split("|");
    // CodeScene's measure: shared commits over the two files' average, here 8+ and half or more.
    const avg = ((solo.get(a) ?? 0) + (solo.get(b) ?? 0)) / 2;
    if (n < 8 || n / Math.max(1, avg) < 0.5) continue;
    const pct = Math.min(100, Math.round((n / Math.max(1, avg)) * 100));
    for (const [mine, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const me = owner(mine) ?? "";
      const them = owner(other) ?? "";
      if (seen.has(`${me}|${them}`)) continue;
      seen.add(`${me}|${them}`);
      const act = action(
        "coupled",
        key,
        50,
        base(mine),
        `Untangle ${base(mine)} from ${ctx.nameOf(them)}`,
        `changes with ${base(other)} (${ctx.nameOf(them)}) · ${n} shared commits, ${pct}%`,
        `\`${mine}\` (${ctx.nameOf(me)}) and \`${other}\` (${ctx.nameOf(them)}) changed together in ${n} commits over 90 days (${pct}% of their changes), though they belong to different features. Find the hidden dependency between them, then either make it explicit (a shared module or a typed interface) or move the code to the feature that owns it. ${DONE}`,
        [mine, other],
      );
      out.set(me, [...(out.get(me) ?? []), act]);
    }
  }
  return out;
}

/** Every general check, by owner id (feature, hub or Uncharted). */
export function generalChecks(
  ctx: CheckContext,
  ix = buildIndexes(ctx),
): Map<string, FeatureMapAction[]> {
  const out = couplingChecks(ctx);
  const owners: [string, readonly string[]][] = [
    ...ctx.assignment.features,
    ...[...ctx.assignment.hubs].map(([id, rel]) => [id, [rel]] as [string, string[]]),
  ];
  for (const [id, paths] of owners)
    out.set(id, [...(out.get(id) ?? []), ...ownerChecks(ctx, ix, id, paths)]);
  return out;
}

// ── The snapshot ────────────────────────────────────────────────────────────

export interface SnapshotInput {
  readonly model: ProjectModel;
  readonly manifest: FeatureMapManifest;
  readonly now: Date;
  readonly evidenceSince?: (actionId: string) => number;
  /** Measures a dependency's size on disk (see {@link createDepSizer}). */
  readonly depSize?: (root: string, key: string) => Promise<number>;
  /** Project-rule findings by owner id, already quoting their rule. */
  readonly ruleActions?: (ctx: CheckContext) => Map<string, FeatureMapAction[]>;
  readonly rules?: readonly string[];
  readonly explain: (feature: {
    name: string;
    role: FeatureMapFeature["role"];
    paths: readonly string[];
  }) => string;
  readonly buildPrompt: string;
}

const featureName = (manifest: FeatureMapManifest, id: string): string =>
  id === UNCHARTED
    ? "Uncharted"
    : id.startsWith("hub:")
      ? base(id.slice(4))
      : (manifest.features.find((f) => f.id === id)?.name ?? id);

/** Measure, check and lay out the project's features as the app shows them. */
export async function buildFeatureMapSnapshot(input: SnapshotInput): Promise<FeatureMapSnapshot> {
  const { model, manifest } = input;
  const now = input.now.getTime();
  const assignment = assignFeatures(model, manifest);
  const depSizes = new Map<string, number>();
  if (input.depSize) {
    for (const key of singleUseDeps(model).keys())
      depSizes.set(key, await input.depSize(model.root, key));
  }
  const ctx: CheckContext = {
    model,
    manifest,
    assignment,
    now,
    evidenceSince: input.evidenceSince ?? (() => 0),
    nameOf: (id) => featureName(manifest, id),
    depSizes,
  };
  await nextTick();
  const ix = buildIndexes(ctx);
  const found = generalChecks(ctx, ix);
  await nextTick();
  for (const [id, acts] of input.ruleActions?.(ctx) ?? [])
    found.set(id, [...(found.get(id) ?? []), ...acts]);

  const box = (
    id: string,
    role: FeatureMapFeature["role"],
    paths: readonly string[],
  ): FeatureMapFeature => {
    const m = manifest.features.find((f) => f.id === id);
    const facts = paths
      .map((rel) => model.files.get(rel))
      .filter((f): f is FileFacts => f !== undefined);
    const testable = paths.filter((rel) => ix.hasTest(rel) !== null);
    const changed = paths
      .map((rel) => {
        const h = fileHistory(model.history, rel, now);
        return h ? Date.parse(h.last) : (model.files.get(rel)?.mtimeMs ?? 0);
      })
      .filter((t) => t > 0);
    const seen = new Set<string>();
    const actions = (found.get(id) ?? [])
      .filter((a) => !seen.has(a.id) && seen.add(a.id))
      .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id))
      .slice(0, MAX_ACTIONS);
    const name = featureName(manifest, id);
    return {
      id,
      name,
      area: m?.area ?? "",
      say:
        m?.say ??
        (role === "hub"
          ? "Shared by the features that pass through it."
          : role === "uncharted"
            ? "Files no feature lists yet."
            : ""),
      role,
      files: paths.length,
      lines: facts.reduce((n, f) => n + f.loc, 0),
      maxBranches: Math.max(0, ...facts.map((f) => f.branches)),
      tested: testable.filter((rel) => ix.hasTest(rel)).length,
      testable: testable.length,
      oldestChange: changed.length ? new Date(Math.min(...changed)).toISOString() : null,
      paths: paths.slice(0, MAX_PATHS),
      links: m?.links ?? [],
      actions,
      explain: input.explain({ name, role, paths }),
    };
  };
  const features: FeatureMapFeature[] = manifest.features.map((f) =>
    box(f.id, "feature", assignment.features.get(f.id) ?? []),
  );
  for (const [id, rel] of assignment.hubs) features.push(box(id, "hub", [rel]));
  const uncharted = assignment.features.get(UNCHARTED) ?? [];
  if (uncharted.length) features.push(box(UNCHARTED, "uncharted", uncharted));
  return {
    state: "ready",
    reason: null,
    checkedAt: input.now.toISOString(),
    commit: model.history?.head.slice(0, 7) ?? null,
    scanned: model.files.size,
    truncated: model.truncated,
    features,
    rules: input.rules ?? [],
    buildPrompt: input.buildPrompt,
  };
}

/** The snapshot for a project without a map yet, or one that can't be mapped. */
export function emptyFeatureMapSnapshot(
  state: "none" | "unavailable",
  now: Date,
  buildPrompt: string,
  reason: string | null = null,
): FeatureMapSnapshot {
  return {
    state,
    reason,
    checkedAt: now.toISOString(),
    commit: null,
    scanned: 0,
    truncated: false,
    features: [],
    rules: [],
    buildPrompt,
  };
}
