import fs from "node:fs/promises";
import path from "node:path";
import { setImmediate as nextTick } from "node:timers/promises";
import type ts from "typescript";
import { typescript } from "./lazy-typescript.js";
import { runBackgroundGit } from "../utils/git.js";
import { FEATURE_MAP_FILE, type FeatureMapManifest } from "./feature-map-manifest.js";
import { isGeneratedPath, isTestPath } from "./project-health-scan.js";

// Measures the project for the Feature map. Modelled on project-health-scan: files come from
// `git ls-files`, every read is bounded, and facts are cached per file by mtime + size, so a
// re-check after an edit reads only the files that changed. Full passes yield to the event loop
// every few files so an agent streaming in the same process never stalls.

const MAX_LISTED = 50_000;
const MAX_READ_FILES = 8_000;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_HISTORY_COMMITS = 5_000;
const READ_CONCURRENCY = 8;
const YIELD_EVERY = 20;
const GIT_TIMEOUT_MS = 30_000;
const DAY_MS = 86_400_000;
/** Lines in a copy-paste window, and the fewest characters one must hold to count. */
export const COPY_WINDOW = 10;
const COPY_MIN_CHARS = 300;

// prettier-ignore
const CODE_EXTENSIONS = new Set([
  "astro", "c", "cc", "cjs", "cpp", "cs", "css", "cts", "dart", "ex", "exs", "go", "h", "hpp",
  "java", "jl", "js", "jsx", "kt", "kts", "less", "lua", "m", "mjs", "mm", "mts", "php", "py",
  "rb", "rs", "scala", "scss", "sh", "svelte", "swift", "ts", "tsx", "vue", "zig",
]);
const JS_FAMILY = new Set(["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"]);
const CSS_FAMILY = new Set(["css", "scss", "less"]);

export type FileLang = "js" | "css" | "rs" | "other";

export interface CssRule {
  readonly selector: string;
  readonly line: number;
  /** A light-theme rule (by selector or media query). */
  readonly light: boolean;
  /** Every class the selector names. */
  readonly classes: readonly string[];
  /** Classes the rule styles directly (the last part of each selector). */
  readonly targets: readonly string[];
  readonly literalColor: boolean;
  readonly rawFont: number;
  readonly rawRadius: number;
  readonly rawSpace: number;
  readonly rawZ: boolean;
  readonly important: boolean;
  /** An endless animation with no play-state switch. */
  readonly endless: boolean;
  readonly outlineNone: boolean;
}

export interface UiFacts {
  /** Every class name written into className, literal or in an expression. */
  readonly classes: readonly string[];
  /** Classes from plain `className="…"` only. */
  readonly literalClasses: readonly string[];
  readonly importedNames: readonly string[];
  readonly intervalNoPause: boolean;
  readonly unnamedButtons: number;
  /** `style={{…}}` objects with a fixed colour, size or spacing (calculated values are fine). */
  readonly inlineStyles: number;
  /** On-screen strings showing a placeholder value (undefined, null, NaN, [object Object]). */
  readonly jargon: readonly string[];
  /** On-screen strings, for a project's own wording rule. */
  readonly shown: readonly string[];
}

export interface BridgeWrapper {
  readonly name: string;
  readonly commands: readonly string[];
  readonly ready: boolean;
}

export interface FileFacts {
  readonly mtimeMs: number;
  readonly size: number;
  readonly lang: FileLang;
  readonly loc: number;
  /** Branches in the file's most tangled function (JS family and Rust; 0 elsewhere). */
  readonly branches: number;
  /** That function's name and line. */
  readonly worstFn: string;
  readonly worstLine: number;
  readonly maxDepth: number;
  readonly todos: number;
  /** Mostly data (tables, catalogs, release notes): long by nature. */
  readonly isData: boolean;
  readonly exports: readonly string[];
  /** Identifiers named in the file (JS family only). */
  readonly idents: ReadonlySet<string> | null;
  readonly imports: readonly string[];
  /** Top-level helpers it defines, for "same job, two ways". */
  readonly helpers: readonly string[];
  /** Copy-paste windows: [key, first line]. */
  readonly windows: readonly (readonly [string, number])[];
  readonly modelIds: readonly string[];
  readonly prompty: boolean;
  readonly ui: UiFacts | null;
  readonly css: readonly CssRule[] | null;
  /** Theme token families the stylesheet defines (`--space-`, `--radius-`…). */
  readonly tokens: readonly string[];
  /** Variables used as an animation pause switch (`animation-play-state: var(--x)`). */
  readonly pauseVars: readonly string[];
  readonly rustCommands: readonly string[];
  /** Commands registered in a `generate_handler!` list; null when the file has none. */
  readonly rustHandler: readonly string[] | null;
  /** Lines that spawn a process without `hide_console`. */
  readonly rustSpawns: readonly number[];
  readonly hasTestModule: boolean;
  readonly definesReady: boolean;
  readonly wrappers: readonly BridgeWrapper[];
  /** Commands it invokes directly. */
  readonly invokes: readonly string[];
  /** For test files: the module names they import or mock. */
  readonly testStems: readonly string[];
  /** For package.json: its dependency names. */
  readonly deps: readonly string[] | null;
  /** For package.json: the files it publishes, as written (`./dist/index.js`, `./src/*`). */
  readonly entries: readonly string[] | null;
}

export interface FileTouch {
  /** Commit time, ms. */
  readonly at: number;
  readonly fix: boolean;
  readonly model: string | null;
}

export interface ProjectHistory {
  readonly head: string;
  /** Newest first, by current path (renames followed). */
  readonly touches: ReadonlyMap<string, readonly FileTouch[]>;
  /** Small commits (≤ 12 files) from the last 90 days, for files that change together. */
  readonly commits: readonly { readonly at: number; readonly files: readonly string[] }[];
  /** When each AI model first co-authored a commit here. */
  readonly modelsFirstSeen: ReadonlyMap<string, number>;
}

export interface ProjectModel {
  /** Absolute repo root. */
  readonly root: string;
  /** Repo-relative POSIX path → facts, for every file read. */
  readonly files: ReadonlyMap<string, FileFacts>;
  /** Every listed path (tracked and untracked, not ignored). */
  readonly listed: number;
  readonly truncated: boolean;
  readonly history: ProjectHistory | null;
}

export type ScanResult = { ok: true; model: ProjectModel } | { ok: false; reason: string };

export interface FeatureMapScanner {
  /** List the project's files and re-read any that changed. */
  scan(cwd: string, signal?: AbortSignal): Promise<ScanResult>;
  /** Stat every known file and re-read the ones that changed (after a shell command). */
  sweep(signal?: AbortSignal): Promise<ScanResult>;
  /** Re-read only these files (absolute or repo-relative); the rest stay as they were. */
  touch(paths: readonly string[], signal?: AbortSignal): Promise<ScanResult>;
  /** Re-read Git history when HEAD moved. */
  refreshHistory(signal?: AbortSignal): Promise<void>;
  /** Files read from disk so far (for tests and the scan-time log). */
  readonly reads: number;
}

const ext = (rel: string): string => {
  const name = rel.slice(rel.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
};
const baseName = (rel: string): string => rel.slice(rel.lastIndexOf("/") + 1);

/** Files the map reads: source, and package.json for dependencies. */
export function isMappedFile(rel: string): boolean {
  if (rel === FEATURE_MAP_FILE) return false;
  if (baseName(rel) === "package.json") return !rel.split("/").includes("node_modules");
  return CODE_EXTENSIONS.has(ext(rel)) && !isGeneratedPath(rel);
}

export function langOf(rel: string): FileLang {
  const e = ext(rel);
  if (JS_FAMILY.has(e)) return "js";
  if (CSS_FAMILY.has(e)) return "css";
  return e === "rs" ? "rs" : "other";
}

// ── Per-file facts ─────────────────────────────────────────────────────────

const MODEL_ID =
  /["'`]((?:claude-(?:opus|sonnet|haiku)|gpt-\d|gemini-\d|glm-\d|kimi-k\d)[\w.-]*)["'`]/gi;
const PROMPTY = /\b(You are (?:a|an)\b|system prompt|systemPrompt)\b/;
// Words that are a bug on any screen. A project's own banned words come from its AGENTS.md.
const JARGON = /\b(undefined|null|NaN)\b|\[object Object\]/;
// A TODO that links its issue is tracked work, not forgotten work.
const TODO = /\b(TODO|FIXME|HACK|XXX)\b/g;
const TRACKED = /#\d+|https?:\/\/|\b[A-Z][A-Z\d]+-\d+\b/;
// prettier-ignore
const HELPER_STOP = new Set([
  "subscribe", "context", "render", "handler", "default", "update", "reset", "cleanup", "onClick",
  "onChange", "onKeyDown", "onSubmit", "useStyles", "getState", "setState", "createServer",
  "dispose", "toString", "toJSON", "handle", "callback", "listener", "process", "run", "main",
  "start", "stop",
]);
const LITERAL_COLOR = /#[0-9a-f]{3,8}\b|\b(rgb|rgba|hsl|hsla)\(\s*\d/i;
const TOKEN_FAMILIES = ["--fs-", "--radius-", "--space-", "--z-"] as const;

interface BranchKinds {
  readonly decisions: ReadonlySet<ts.SyntaxKind>;
  readonly logical: ReadonlySet<ts.SyntaxKind>;
}
let branchKinds: BranchKinds | undefined;

/** The syntax kinds that count as a decision; built on first use (see lazy-typescript.ts). */
function branchKindSets(): BranchKinds {
  if (branchKinds) return branchKinds;
  const ts = typescript();
  branchKinds = {
    decisions: new Set<ts.SyntaxKind>([
      ts.SyntaxKind.IfStatement,
      ts.SyntaxKind.ConditionalExpression,
      ts.SyntaxKind.ForStatement,
      ts.SyntaxKind.ForInStatement,
      ts.SyntaxKind.ForOfStatement,
      ts.SyntaxKind.WhileStatement,
      ts.SyntaxKind.DoStatement,
      ts.SyntaxKind.CatchClause,
      ts.SyntaxKind.CaseClause,
    ]),
    logical: new Set<ts.SyntaxKind>([
      ts.SyntaxKind.AmpersandAmpersandToken,
      ts.SyntaxKind.BarBarToken,
      ts.SyntaxKind.QuestionQuestionToken,
      ts.SyntaxKind.AmpersandAmpersandEqualsToken,
      ts.SyntaxKind.BarBarEqualsToken,
      ts.SyntaxKind.QuestionQuestionEqualsToken,
    ]),
  };
  return branchKinds;
}

export interface WorstFunction {
  /** Decision points: if, loops, case, catch, ternaries and runs of &&, || or ??. */
  readonly branches: number;
  readonly name: string;
  readonly line: number;
}

const NO_FUNCTION: WorstFunction = { branches: 0, name: "", line: 0 };

function functionName(node: ts.FunctionLikeDeclaration, sf: ts.SourceFile): string {
  const ts = typescript();
  if (ts.isConstructorDeclaration(node)) return "constructor";
  const own = node.name;
  if (own && (ts.isIdentifier(own) || ts.isStringLiteral(own) || ts.isPrivateIdentifier(own)))
    return own.text;
  const p = node.parent;
  if ((ts.isVariableDeclaration(p) || ts.isPropertyAssignment(p)) && ts.isIdentifier(p.name))
    return p.name.text;
  if (ts.isCallExpression(p)) return `${p.expression.getText(sf).slice(0, 40)} callback`;
  return "an inline function";
}

/**
 * The most tangled function in a JS-family file, by the parser: each function counts on its own
 * (nested ones too), as complexity rules do; strings and comments never count. A run of the
 * same operator (`a && b && c`) counts once, as in cognitive complexity.
 */
export function worstJsFunction(text: string, rel: string): WorstFunction {
  const ts = typescript();
  const { decisions: DECISIONS, logical: LOGICAL } = branchKindSets();
  const kind = /\.tsx$/.test(rel)
    ? ts.ScriptKind.TSX
    : /\.[cm]?ts$/.test(rel)
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JSX;
  const sf = ts.createSourceFile(rel || "file.tsx", text, ts.ScriptTarget.Latest, true, kind);
  let worst = NO_FUNCTION;
  const visit = (node: ts.Node, count: { n: number }): void => {
    if (ts.isFunctionLike(node) && "body" in node && node.body) {
      const own = { n: 0 };
      ts.forEachChild(node, (c) => visit(c, own));
      if (own.n > worst.branches)
        worst = {
          branches: own.n,
          name: functionName(node as ts.FunctionLikeDeclaration, sf),
          line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
        };
      return;
    }
    if (DECISIONS.has(node.kind)) count.n++;
    else if (ts.isBinaryExpression(node) && LOGICAL.has(node.operatorToken.kind)) {
      const p = node.parent;
      if (!(ts.isBinaryExpression(p) && p.operatorToken.kind === node.operatorToken.kind))
        count.n++;
    }
    ts.forEachChild(node, (c) => visit(c, count));
  };
  ts.forEachChild(sf, (c) => visit(c, { n: 0 }));
  return worst;
}

/** Rust has no parser here: strings and comments out, then each `fn` body's decisions. */
export function worstRustFunction(text: string): WorstFunction {
  const clean = text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, "")
    .replace(/r(#*)"[\s\S]*?"\1/g, '""')
    .replace(/"(?:[^"\\]|\\.)*"/g, '""');
  let worst = NO_FUNCTION;
  for (const m of clean.matchAll(/\bfn\s+(\w+)[^{;]*\{/g)) {
    const start = (m.index ?? 0) + m[0].length;
    let depth = 1;
    let end = start;
    while (end < clean.length && depth) {
      const ch = clean[end++];
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
    }
    const body = clean.slice(start, end);
    const arms = (body.match(/=>/g) ?? []).length - (body.match(/\bmatch\b/g) ?? []).length;
    const n = (body.match(/\b(if|while|for)\b|&&|\|\|/g) ?? []).length + Math.max(0, arms);
    if (n > worst.branches)
      worst = {
        branches: n,
        name: m[1] ?? "",
        line: clean.slice(0, m.index ?? 0).split("\n").length,
      };
  }
  return worst;
}

/** Rough size and shape: good enough to rank, not a metric to quote. */
export function measureText(
  text: string,
  rel = "",
): {
  loc: number;
  branches: number;
  worstFn: string;
  worstLine: number;
  maxDepth: number;
  todos: number;
  isData: boolean;
} {
  const lines = text.split("\n");
  const filled = lines.filter((l) => l.trim());
  const loc = filled.filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).length;
  const lang = langOf(rel);
  const worst =
    lang === "js"
      ? worstJsFunction(text, rel)
      : lang === "rs"
        ? worstRustFunction(text)
        : NO_FUNCTION;
  let depth = 0;
  let maxDepth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    if (ch === 123) maxDepth = Math.max(maxDepth, ++depth);
    else if (ch === 125) depth = Math.max(0, depth - 1);
  }
  const todos = lines.reduce((n, l) => n + (TRACKED.test(l) ? 0 : (l.match(TODO) ?? []).length), 0);
  const dataLines = filled.filter((l) => /^\s*["'`]|:\s*["'`[{]/.test(l)).length;
  return {
    loc,
    branches: worst.branches,
    worstFn: worst.name,
    worstLine: worst.line,
    maxDepth,
    todos,
    isData: filled.length > 0 && dataLines / filled.length > 0.5,
  };
}

/** A short, stable key for a run of lines (FNV-1a over the text, plus its length). */
function windowKey(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}:${text.length}`;
}

function copyWindows(text: string): [string, number][] {
  const kept: [string, number][] = [];
  text.split("\n").forEach((raw, i) => {
    const l = raw.trim();
    if (l.length > 3 && !/^(\/\/|\*|\/\*|import |export \{|\}|\);?$|\]|<\/)/.test(l))
      kept.push([l, i + 1]);
  });
  const out: [string, number][] = [];
  for (let i = 0; i + COPY_WINDOW <= kept.length; i++) {
    const joined = kept
      .slice(i, i + COPY_WINDOW)
      .map(([l]) => l)
      .join("\n");
    if (joined.length >= COPY_MIN_CHARS) out.push([windowKey(joined), kept[i]?.[1] ?? 0]);
  }
  return out;
}

function cssRules(text: string): CssRule[] {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const rules: CssRule[] = [];
  const stack: { head: string; at: number; line: number; child: boolean }[] = [];
  let start = 0;
  let line = 1;
  let startLine = 1;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === "\n") line++;
    if (ch === "{") {
      const raw = clean.slice(start, i);
      const lead = raw.length - raw.trimStart().length;
      const head = raw.trim();
      const headLine = startLine + (clean.slice(start, start + lead).match(/\n/g)?.length ?? 0);
      const parent = stack[stack.length - 1];
      if (parent) parent.child = true;
      stack.push({ head, at: i, line: headLine, child: false });
      start = i + 1;
      startLine = line;
    } else if (ch === "}") {
      const b = stack.pop();
      if (b && !b.child && !b.head.startsWith("@")) {
        const media = stack.map((s) => s.head).join(" ");
        rules.push(cssRule(b.head, clean.slice(b.at + 1, i), b.line, media));
      }
      start = i + 1;
      startLine = line;
    } else if (ch === ";" && stack.length === 0) {
      start = i + 1;
      startLine = line;
    }
  }
  return rules;
}

function cssRule(selector: string, body: string, line: number, media: string): CssRule {
  const decls = body
    .split(";")
    .map((d) => d.trim())
    .filter((d) => d.includes(":") && !d.startsWith("--"))
    .map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()] as const);
  let rawFont = 0;
  let rawRadius = 0;
  let rawSpace = 0;
  for (const [k, v] of decls) {
    if (k === "font-size" && /\d+px/.test(v) && !v.includes("var(")) rawFont++;
    if (k === "border-radius" && /^\d+px$/.test(v) && v !== "0px") rawRadius++;
    if (/^(padding|margin|gap|row-gap|column-gap)(-\w+)?$/.test(k) && /\b[1-9]\d*px/.test(v))
      if (!v.includes("var(")) rawSpace++;
  }
  const classes = [...new Set((selector.match(/\.[a-zA-Z][\w-]*/g) ?? []).map((c) => c.slice(1)))];
  const targets = [
    ...new Set(
      selector
        .split(",")
        .map(
          (s) =>
            s
              .trim()
              .split(/[\s>+~]+/)
              .pop() ?? "",
        )
        .flatMap((s) => (s.match(/\.[a-zA-Z][\w-]*/g) ?? []).map((c) => c.slice(1))),
    ),
  ];
  return {
    selector: selector.replace(/\s+/g, " "),
    line,
    light: /data-theme="light"/.test(selector) || /prefers-color-scheme:\s*light/.test(media),
    classes,
    targets,
    literalColor: decls.some(
      ([k, v]) =>
        /^(color|background|background-color|border-color|fill|stroke)$/.test(k) &&
        LITERAL_COLOR.test(v),
    ),
    rawFont,
    rawRadius,
    rawSpace,
    rawZ: decls.some(([k, v]) => k === "z-index" && /^\d+$/.test(v)),
    important: body.includes("!important"),
    endless:
      decls.some(([k, v]) => k === "animation" && /\binfinite\b/.test(v)) &&
      !body.includes("animation-play-state"),
    outlineNone: /outline:\s*(none|0)\b/.test(body) && !/focus/.test(selector),
  };
}

function uiFacts(text: string): UiFacts {
  const classes = new Set<string>();
  const literal = new Set<string>();
  for (const m of text.matchAll(/className=(?:"([^"]*)"|\{([^}]*)\})/g)) {
    const raw =
      m[1] ?? [...(m[2] ?? "").matchAll(/["'`]([^"'`$]*)/g)].map((x) => x[1] ?? "").join(" ");
    for (const c of raw.split(/\s+/)) if (c) classes.add(c);
    if (m[1]) for (const c of m[1].split(/\s+/)) if (c) literal.add(c);
  }
  const importedNames = new Set<string>();
  for (const m of text.matchAll(/import\s+(?:type\s+)?([\w$]+)?\s*,?\s*(?:\{([^}]*)\})?\s*from/g)) {
    if (m[1]) importedNames.add(m[1]);
    for (const n of (m[2] ?? "").split(",")) {
      const name = n
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.replace(/^type\s+/, "");
      if (name) importedNames.add(name);
    }
  }
  let unnamedButtons = 0;
  for (const m of text.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
    if (/aria-label|aria-labelledby|title=/.test(m[1] ?? "")) continue;
    // Drop tags but keep their text: `<span>Save</span>` still names the button.
    const inner = (m[2] ?? "")
      .replace(/<svg\b[\s\S]*?<\/svg>/g, "")
      .replace(/<[^>]*>/g, "")
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
      .trim();
    if (!inner) unnamedButtons++;
  }
  // Only fixed values: a colour or size worked out while the app runs belongs inline.
  const inlineStyles = [...text.matchAll(/style=\{\{([^}]*)\}\}/g)].filter((m) =>
    [
      ...(m[1] ?? "").matchAll(
        /\b(?:color|background|fontSize|fontWeight|margin|padding|border)\w*\s*:\s*([^,]+)/g,
      ),
    ].some((d) => /^(?:"[^"]*"|'[^']*'|-?\d+(?:\.\d+)?)$/.test((d[1] ?? "").trim())),
  ).length;
  const shown = [...text.matchAll(/(?:aria-label|title|placeholder|label)="([^"]+)"/g)]
    .map((m) => m[1] ?? "")
    .concat([...text.matchAll(/>\s*([A-Z][^<>{}=;]{3,})\s*</g)].map((m) => (m[1] ?? "").trim()));
  return {
    classes: [...classes],
    literalClasses: [...literal],
    importedNames: [...importedNames],
    intervalNoPause:
      /\bsetInterval\(/.test(text) && !/visibilitychange|document\.hidden|subscribeTick/.test(text),
    unnamedButtons,
    inlineStyles,
    jargon: [...new Set(shown.filter((s) => JARGON.test(s)))].slice(0, 12),
    shown: [...new Set(shown)].slice(0, 80),
  };
}

/** Spawns that skip `hide_console` flash a console on Windows; gated and test code is fine. */
function rustSpawns(text: string): number[] {
  const lines = text.split("\n");
  const testAt = lines.findIndex((l) => /mod tests\b/.test(l));
  const bad: number[] = [];
  lines.forEach((l, i) => {
    if (!/Command::new\(/.test(l) || (testAt >= 0 && i > testAt)) return;
    const near = lines.slice(Math.max(0, i - 1), i + 3).join(" ");
    const gate = lines.slice(Math.max(0, i - 12), i).join(" ");
    if (!/hide_console/.test(near) && !/cfg\((unix|test|target_os = "(macos|linux)")\)/.test(gate))
      bad.push(i + 1);
  });
  return bad;
}

const stemOf = (spec: string): string =>
  baseName(spec)
    .replace(/\.(?:[cm]?[jt]sx?|rs|css)$/, "")
    .replace(/\.js$/, "");

/** Everything the map's checks need from one file, so checks never re-read it. */
export function readFacts(rel: string, text: string, mtimeMs = 0, size = text.length): FileFacts {
  const lang = langOf(rel);
  const m = measureText(text, rel);
  const js = lang === "js";
  const tsx = /\.(tsx|jsx)$/.test(rel);
  const test = isTestPath(rel);
  const imports = js
    ? [
        ...new Set(
          [...text.matchAll(/(?:from\s+|import\(\s*|require\(\s*|import\s+)["']([^"']+)["']/g)].map(
            (x) => x[1] ?? "",
          ),
        ),
      ]
    : [];
  const helpers: string[] = [];
  if (js && !test) {
    for (const x of text.matchAll(
      /^(?:export )?(?:async )?function (\w+)|^(?:export )?const (\w+) = (?:async )?(?:\([^)]*\)|\w+) =>/gm,
    )) {
      const name = x[1] ?? x[2] ?? "";
      if (name.length >= 6 && !HELPER_STOP.has(name) && !/^[A-Z]/.test(name)) helpers.push(name);
    }
  }
  const tokens = new Set<string>();
  const pauseVars = new Set<string>();
  if (lang === "css") {
    for (const fam of TOKEN_FAMILIES)
      if (new RegExp(`(^|[\\s;{])${fam}[\\w-]+\\s*:`).test(text)) tokens.add(fam);
    for (const x of text.matchAll(/animation-play-state:\s*var\((--[\w-]+)/g))
      if (x[1]) pauseVars.add(x[1]);
  }
  const handlerAt = lang === "rs" ? text.indexOf("generate_handler![") : -1;
  const wrappers: BridgeWrapper[] = [];
  if (js && text.includes("invoke")) {
    // Each top-level export runs until the next one, so a one-line function can't swallow its neighbour.
    for (const chunk of text.split(/^(?=export )/m)) {
      const name = /^export async function (\w+)/.exec(chunk)?.[1];
      if (!name) continue;
      const commands = [...chunk.matchAll(/\binvoke(?:<[^>]*>)?\(\s*["'](\w+)["']/g)].map(
        (c) => c[1] ?? "",
      );
      if (commands.length)
        wrappers.push({ name, commands, ready: chunk.includes("waitForReady()") });
    }
  }
  return {
    mtimeMs,
    size,
    lang,
    ...m,
    exports:
      js && !test
        ? [...text.matchAll(/^export (?:async )?(?:function\*?|const|let|class|enum) (\w+)/gm)].map(
            (x) => x[1] ?? "",
          )
        : [],
    idents: js ? new Set(text.match(/[A-Za-z_$][\w$]*/g) ?? []) : null,
    imports,
    helpers,
    windows: (js || lang === "rs") && !test ? copyWindows(text) : [],
    modelIds: test ? [] : [...new Set([...text.matchAll(MODEL_ID)].map((x) => x[1] ?? ""))],
    prompty: !test && PROMPTY.test(text),
    ui: tsx && !test ? uiFacts(text) : null,
    css: lang === "css" ? cssRules(text) : null,
    tokens: [...tokens],
    pauseVars: [...pauseVars],
    rustCommands:
      lang === "rs"
        ? [
            ...text.matchAll(
              /#\[tauri::command[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/g,
            ),
          ].map((x) => x[1] ?? "")
        : [],
    rustHandler:
      handlerAt >= 0
        ? (text.slice(handlerAt, text.indexOf("]", handlerAt)).match(/[\w:]+/g) ?? [])
            .slice(1)
            .map((n) => n.split("::").pop() ?? n)
        : null,
    rustSpawns: lang === "rs" ? rustSpawns(text) : [],
    hasTestModule: lang === "rs" && /#\[cfg\(test\)\]/.test(text),
    definesReady: js && /(?:function|const)\s+waitForReady\b/.test(text),
    wrappers,
    invokes: js
      ? [
          ...new Set(
            [...text.matchAll(/\binvoke(?:<[^>]*>)?\(\s*["'](\w+)["']/g)].map((x) => x[1] ?? ""),
          ),
        ]
      : [],
    testStems: test
      ? [
          ...new Set(
            [
              ...text.matchAll(
                /(?:from\s+|import\(\s*|require\(\s*|mock\(\s*|import\s+)["']([^"']+)["']/g,
              ),
            ].map((x) => stemOf(x[1] ?? "")),
          ),
        ]
      : [],
    deps: baseName(rel) === "package.json" ? packageDeps(text) : null,
    entries: baseName(rel) === "package.json" ? packageEntries(text) : null,
  };
}

/** The files a package.json publishes (main, module, types, bin, exports), as written. */
export function packageEntries(text: string): string[] {
  const out: string[] = [];
  const collect = (v: unknown): void => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === "object") Object.values(v).forEach(collect);
  };
  try {
    const pkg = JSON.parse(text) as Record<string, unknown>;
    for (const k of ["main", "module", "browser", "types", "typings", "source", "bin", "exports"])
      collect(pkg[k]);
  } catch {
    return [];
  }
  return [...new Set(out.filter((e) => /^\.?\.?\/?[\w@*]/.test(e)))].slice(0, 200);
}

function packageDeps(text: string): string[] {
  try {
    const pkg = JSON.parse(text) as { dependencies?: unknown };
    return pkg.dependencies && typeof pkg.dependencies === "object"
      ? Object.keys(pkg.dependencies)
      : [];
  } catch {
    return [];
  }
}

// ── Git ─────────────────────────────────────────────────────────────────────

async function git(
  args: readonly string[],
  cwd: string,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    const { stdout } = await runBackgroundGit(args, {
      cwd,
      signal,
      timeoutMs: GIT_TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024,
    });
    return stdout;
  } catch {
    return null;
  }
}

const AI_TRAILER = /Co-Authored-By:\s*((?:Claude|GPT|Gemini|Codex|GG Coder)[^<\n]*?)\s*</i;

/** Parse `git log -M --name-status --format=%x1e%cI%x1f%B%x1f`, newest first, following renames. */
export function parseHistory(out: string, head: string, now: number): ProjectHistory {
  const renamed = new Map<string, string>();
  const current = (p: string): string => {
    for (let i = 0; i < 20 && renamed.has(p); i++) p = renamed.get(p) ?? p;
    return p;
  };
  const touches = new Map<string, FileTouch[]>();
  const commits: { at: number; files: string[] }[] = [];
  const modelsFirstSeen = new Map<string, number>();
  for (const block of out.split("\x1e")) {
    if (!block.trim()) continue;
    const [date = "", body = "", status = ""] = block.split("\x1f");
    const at = Date.parse(date.trim());
    if (!Number.isFinite(at)) continue;
    const model =
      AI_TRAILER.exec(body)?.[1]
        ?.replace(/\s*\(1M context\)/i, "")
        .trim() ?? null;
    if (model) modelsFirstSeen.set(model, at); // newest first, so the last write is the earliest
    const fix = /^\s*(fix|hotfix|revert)\b/i.test(body);
    const files: string[] = [];
    for (const line of status.split("\n")) {
      const parts = line.split("\t");
      const code = parts[0]?.trim() ?? "";
      if (!code) continue;
      const unquote = (p: string | undefined): string => (p ?? "").replace(/^"(.*)"$/, "$1");
      if (code.startsWith("R") && parts[2]) {
        const to = current(unquote(parts[2]));
        renamed.set(unquote(parts[1]), to);
        files.push(to);
      } else if (parts[1]) files.push(current(unquote(parts[1])));
    }
    for (const f of new Set(files)) {
      const list = touches.get(f);
      const t = { at, fix, model };
      if (list) list.push(t);
      else touches.set(f, [t]);
    }
    if (files.length <= 12 && now - at <= 90 * DAY_MS)
      commits.push({ at, files: [...new Set(files)] });
  }
  return { head, touches, commits, modelsFirstSeen };
}

export interface FileHistory {
  /** ISO date of the last change. */
  readonly last: string;
  readonly first: string;
  readonly commits: number;
  readonly recent: number;
  readonly changes90: number;
  readonly fixes90: number;
  /** Newest fix in the last 90 days, ms; 0 without one. */
  readonly lastFixAt: number;
}

/** One file's history, counting only commits after `since` (ms) when given. */
export function fileHistory(
  history: ProjectHistory | null,
  rel: string,
  now: number,
  since = 0,
): FileHistory | null {
  const all = history?.touches.get(rel);
  if (!all?.length) return null;
  const t = since ? all.filter((x) => x.at > since) : all;
  const within = (days: number) => t.filter((x) => now - x.at <= days * DAY_MS);
  const fixes = within(90).filter((x) => x.fix);
  return {
    last: new Date(all[0]?.at ?? 0).toISOString(),
    first: new Date(all[all.length - 1]?.at ?? 0).toISOString(),
    commits: all.length,
    recent: within(30).length,
    changes90: within(90).length,
    fixes90: fixes.length,
    lastFixAt: fixes[0]?.at ?? 0,
  };
}

// ── Features ────────────────────────────────────────────────────────────────

export const UNCHARTED = "uncharted";
export const hubId = (rel: string): string => `hub:${rel}`;

export interface Assignment {
  /** Feature id → its files (tests and ignored paths left out). */
  readonly features: ReadonlyMap<string, readonly string[]>;
  /** Hub id → its one file, in manifest order. */
  readonly hubs: ReadonlyMap<string, string>;
  /** File → owner (feature id, hub id or {@link UNCHARTED}). */
  readonly owners: ReadonlyMap<string, string>;
}

const covers = (entry: string, rel: string): boolean =>
  entry.endsWith("/") ? rel.startsWith(entry) : rel === entry;

/** Resolve a relative import to a known file, the way bundlers and TS ESM do. */
export function resolveImport(
  from: string,
  spec: string,
  known: { has(rel: string): boolean },
): string | null {
  if (!spec.startsWith(".")) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  const stripped = base.replace(/\.(m|c)?js$/, "");
  const candidates = [
    base,
    `${stripped}.ts`,
    `${stripped}.tsx`,
    `${stripped}.mts`,
    `${stripped}.js`,
    `${stripped}.jsx`,
    `${stripped}.mjs`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
    `${base}/index.js`,
  ];
  return candidates.find((c) => known.has(c)) ?? null;
}

/**
 * Who owns each file: listed features first (in manifest order), then hubs, then files no feature
 * lists, by what they import and what imports them. Whatever is left is Uncharted.
 */
export function assignFeatures(model: ProjectModel, manifest: FeatureMapManifest): Assignment {
  const ignored = (rel: string): boolean => manifest.ignore.some((e) => covers(e, rel));
  const mappable = [...model.files.keys()].filter(
    (rel) => !isTestPath(rel) && !ignored(rel) && baseName(rel) !== "package.json",
  );
  const owners = new Map<string, string>();
  const hubs = new Map<string, string>();
  for (const rel of manifest.hubs) if (model.files.has(rel)) hubs.set(hubId(rel), rel);
  const hubFiles = new Set(hubs.values());
  for (const rel of hubFiles) owners.set(rel, hubId(rel));
  for (const f of manifest.features) {
    for (const rel of mappable) {
      if (!owners.has(rel) && f.files.some((e) => covers(e, rel))) owners.set(rel, f.id);
    }
  }
  const featureIds = new Set(manifest.features.map((f) => f.id));
  const known = { has: (rel: string) => model.files.has(rel) };
  const importedBy = new Map<string, string[]>();
  for (const rel of mappable) {
    for (const spec of model.files.get(rel)?.imports ?? []) {
      const to = resolveImport(rel, spec, known);
      if (to) importedBy.set(to, [...(importedBy.get(to) ?? []), rel]);
    }
  }
  // Two passes, so a helper only reached through another newly placed file still finds its home.
  for (let pass = 0; pass < 2; pass++) {
    for (const rel of mappable) {
      if (owners.has(rel)) continue;
      const near = [
        ...(model.files.get(rel)?.imports ?? []).map((s) => resolveImport(rel, s, known)),
        ...(importedBy.get(rel) ?? []),
      ];
      const votes = new Map<string, number>();
      for (const other of near) {
        const owner = other ? owners.get(other) : undefined;
        if (owner && featureIds.has(owner)) votes.set(owner, (votes.get(owner) ?? 0) + 1);
      }
      const ranked = [...votes].sort((a, b) => b[1] - a[1]);
      const [best, second] = ranked;
      if (best && (!second || best[1] > second[1])) owners.set(rel, best[0]);
    }
  }
  for (const rel of mappable) if (!owners.has(rel)) owners.set(rel, UNCHARTED);
  const features = new Map<string, string[]>();
  for (const f of manifest.features) features.set(f.id, []);
  features.set(UNCHARTED, []);
  for (const [rel, owner] of owners) if (!hubFiles.has(rel)) features.get(owner)?.push(rel);
  return { features, hubs, owners };
}

// ── The scanner ─────────────────────────────────────────────────────────────

/**
 * A scanner for one project with a per-file cache (by mtime + size). Calls are serialized, so a
 * re-check never races a full pass.
 */
export function createFeatureMapScanner(): FeatureMapScanner {
  let root: string | null = null;
  let listed: string[] = [];
  let truncated = false;
  let files = new Map<string, FileFacts>();
  let history: ProjectHistory | null = null;
  let reads = 0;
  let chain: Promise<unknown> = Promise.resolve();

  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = chain.then(run, run);
    chain = next.catch(() => {});
    return next;
  };

  const model = (): ScanResult =>
    root
      ? { ok: true, model: { root, files, listed: listed.length, truncated, history } }
      : { ok: false, reason: "The project hasn't been mapped yet." };

  /** Re-read the files whose stat changed; drop the ones that are gone. */
  async function refresh(rels: readonly string[], signal?: AbortSignal): Promise<void> {
    const top = root;
    if (!top) return;
    let next = 0;
    let done = 0;
    const worker = async (): Promise<void> => {
      while (next < rels.length && !signal?.aborted) {
        const rel = rels[next++];
        if (rel === undefined) continue;
        try {
          const stat = await fs.lstat(path.join(top, rel));
          if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
            files.delete(rel);
            continue;
          }
          const cached = files.get(rel);
          if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) continue;
          const text = await fs.readFile(path.join(top, rel), { encoding: "utf8", signal });
          reads++;
          files.set(rel, readFacts(rel, text, stat.mtimeMs, stat.size));
        } catch {
          files.delete(rel); // deleted or unreadable
        }
        if (++done % YIELD_EVERY === 0) await nextTick();
      }
    };
    await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, rels.length) }, worker));
  }

  async function loadHistory(signal?: AbortSignal): Promise<void> {
    if (!root) return;
    const head = (await git(["rev-parse", "HEAD"], root, signal))?.trim() ?? "";
    if (!head) {
      history = null;
      return;
    }
    if (history?.head === head) return;
    const out = await git(
      [
        "log",
        "-M",
        "--no-merges",
        `-n${MAX_HISTORY_COMMITS}`,
        "--name-status",
        "--format=%x1e%cI%x1f%B%x1f",
      ],
      root,
      signal,
    );
    if (out === null) return;
    await nextTick();
    history = parseHistory(out, head, Date.now());
  }

  return {
    get reads() {
      return reads;
    },
    scan(cwd, signal) {
      return serial(async () => {
        const topOut = await git(["rev-parse", "--show-toplevel"], cwd, signal);
        if (!topOut?.trim())
          return {
            ok: false,
            reason:
              "This folder isn't a Git repository, so there's no file list or history to map.",
          };
        const top = path.resolve(topOut.trim());
        if (top !== root) {
          files = new Map();
          history = null;
        }
        root = top;
        const [tracked, untracked] = await Promise.all([
          git(["ls-files", "-z", "--cached"], top, signal),
          git(["ls-files", "-z", "--others", "--exclude-standard"], top, signal),
        ]);
        if (tracked === null || untracked === null)
          return { ok: false, reason: "Git couldn't list this project's files." };
        const all = [...new Set([...tracked.split("\0"), ...untracked.split("\0")])]
          .filter(Boolean)
          .sort();
        listed = all.length > MAX_LISTED ? all.slice(0, MAX_LISTED) : all;
        const mapped = listed.filter(isMappedFile);
        truncated = all.length > MAX_LISTED || mapped.length > MAX_READ_FILES;
        const kept = new Set(mapped.slice(0, MAX_READ_FILES));
        for (const rel of [...files.keys()]) if (!kept.has(rel)) files.delete(rel);
        await refresh([...kept], signal);
        if (!history) await loadHistory(signal);
        return model();
      });
    },
    sweep(signal) {
      return serial(async () => {
        await refresh([...files.keys()], signal);
        return model();
      });
    },
    touch(paths, signal) {
      return serial(async () => {
        const top = root;
        if (!top) return model();
        const rels = new Set<string>();
        for (const p of paths) {
          const rel = (path.isAbsolute(p) ? path.relative(top, p) : p).split(path.sep).join("/");
          if (!rel || rel.startsWith("../") || rel === ".." || path.isAbsolute(rel)) continue;
          if (files.has(rel) || (isMappedFile(rel) && files.size < MAX_READ_FILES)) rels.add(rel);
        }
        await refresh([...rels], signal);
        return model();
      });
    },
    refreshHistory(signal) {
      return serial(() => loadHistory(signal));
    },
  };
}
