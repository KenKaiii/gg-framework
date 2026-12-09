import fs from "node:fs/promises";
import path from "node:path";
import type { PlayRiskyKind } from "@kenkaiiii/gg-protocol";
import { mayInstall } from "@kenkaiiii/gg-engine/internal/core/package-cooldown.js";

/**
 * Steps a Play coder can't take without the user's yes, checked in code before
 * the tool runs: pushes, merges, branch deletes, installs that name packages,
 * and edits to dependency manifests or `.env` files. Each check returns the
 * step's kind and a short name for it, or null when the call is safe.
 */

/** A risky step: its kind (what a channel can allow) and what the ask card calls it. */
export interface RiskyStep {
  kind: PlayRiskyKind;
  label: string;
}

const step = (kind: PlayRiskyKind, label: string): RiskyStep => ({ kind, label });

/** Each kind as the approval card's "This job" hint names it. */
export const RISKY_KIND_NAMES: Readonly<Record<PlayRiskyKind, string>> = {
  push: "pushes",
  merge: "merges",
  "branch-delete": "branch deletes",
  install: "installs",
  deps: "dependency edits",
  env: ".env edits",
};

/** The approval card's answer, by option value or label; anything else is a reject. */
export function riskyAnswer(answer: unknown): "once" | "job" | "reject" {
  const said = typeof answer === "string" ? answer.trim().toLowerCase() : "";
  if (said === "once" || said === "allow once") return "once";
  if (said === "job" || said === "this job") return "job";
  return "reject";
}

const SHELLS = new Set(["bash", "sh", "zsh", "dash", "fish"]);
const WRAPPERS = new Set(["sudo", "command", "exec", "nohup", "time", "env", "xargs"]);

/** A command line split into simple commands, each a list of words (quotes removed). */
function simpleCommands(cmd: string): string[][] {
  const out: string[][] = [];
  let words: string[] = [];
  let word = "";
  let inWord = false;
  let quote: '"' | "'" | null = null;
  const endWord = () => {
    if (inWord) words.push(word);
    word = "";
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) out.push(words);
    words = [];
  };
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === "\\" && quote === '"' && i + 1 < cmd.length) word += cmd[++i];
      else word += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      inWord = true;
    } else if (ch === "\\" && i + 1 < cmd.length) {
      word += cmd[++i];
      inWord = true;
    } else if (/[;&|\n()`]/.test(ch)) {
      endCommand();
    } else if (ch === "$" && cmd[i + 1] === "(") {
      endCommand();
      i++;
    } else if (/\s/.test(ch)) {
      endWord();
    } else {
      word += ch;
      inWord = true;
    }
  }
  endCommand();
  return out;
}

/** The program's words, past env assignments and wrappers like sudo. */
function programWords(words: string[]): string[] {
  let i = 0;
  while (i < words.length) {
    const w = words[i]!;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) i++;
    else if (WRAPPERS.has(path.basename(w))) {
      i++;
      while (i < words.length && words[i]!.startsWith("-")) i++;
    } else break;
  }
  return words.slice(i);
}

/** git's subcommand and its arguments, past global options like -C dir. */
function gitArgs(rest: string[]): string[] {
  let i = 0;
  while (i < rest.length && rest[i]!.startsWith("-")) {
    i += /^-[Cc]$|^--(?:git-dir|work-tree|namespace)$/.test(rest[i]!) ? 2 : 1;
  }
  return rest.slice(i);
}

function gitStep(rest: string[]): RiskyStep | null {
  const [sub, ...args] = gitArgs(rest);
  if (sub === "push") {
    const deletes = args.some((a) => a === "--delete" || a === "-d" || /^\+?:[^/]/.test(a));
    return deletes
      ? step("branch-delete", "deleting a remote branch (git push --delete)")
      : step("push", "git push");
  }
  if (sub === "merge") {
    if (args.some((a) => a === "--abort" || a === "--quit")) return null;
    return step("merge", "git merge");
  }
  if (sub === "branch") {
    const deletes = args.some((a) => a === "--delete" || /^-[A-Za-z]*[dD]/.test(a));
    return deletes ? step("branch-delete", "deleting a branch (git branch -d)") : null;
  }
  return null;
}

/** Words that name packages, past the flags (and the flag values that aren't packages). */
function packagesNamed(args: string[], valueFlags: ReadonlySet<string>): string[] {
  const named: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a.startsWith("-")) {
      if (valueFlags.has(a)) i++;
      continue;
    }
    if (a === "." || a.startsWith("./") || a.startsWith("../")) continue;
    named.push(a);
  }
  return named;
}

const NODE_INSTALL = new Set(["install", "i", "in", "add", "isntall"]);
const NODE_NOT_INSTALL = new Set(["run", "exec", "x", "dlx", "test", "create", "why", "list"]);
const NODE_VALUE_FLAGS = new Set(["--filter", "-F", "-C", "--dir", "--prefix", "--cwd", "-w"]);
const PIP_VALUE_FLAGS = new Set(["-r", "--requirement", "-c", "--constraint", "-e", "--editable"]);

/** npm/pnpm/yarn/bun: an install or add that names a package (a bare install only restores). */
function nodeInstall(manager: string, rest: string[]): RiskyStep | null {
  const positional = rest.filter(
    (w, i) => !w.startsWith("-") && !NODE_VALUE_FLAGS.has(rest[i - 1] ?? ""),
  );
  const verb = positional.findIndex((w) => NODE_INSTALL.has(w));
  if (verb < 0) return null;
  if (positional.slice(0, verb).some((w) => NODE_NOT_INSTALL.has(w))) return null;
  const at = rest.indexOf(positional[verb]!);
  const named = packagesNamed(rest.slice(at + 1), NODE_VALUE_FLAGS);
  return named.length > 0
    ? step("install", `installing ${named.join(", ")} (${manager} ${positional[verb]})`)
    : null;
}

function pipInstall(label: string, args: string[]): RiskyStep | null {
  if (args[0] !== "install") return null;
  const named = packagesNamed(args.slice(1), PIP_VALUE_FLAGS);
  return named.length > 0
    ? step("install", `installing ${named.join(", ")} (${label} install)`)
    : null;
}

/** Other managers: `verb` followed by at least one package. */
function namedBy(label: string, verbs: readonly string[], args: string[]): RiskyStep | null {
  if (!verbs.includes(args[0] ?? "")) return null;
  const named = packagesNamed(args.slice(1), new Set());
  return named.length > 0
    ? step("install", `installing ${named.join(", ")} (${label} ${args[0]})`)
    : null;
}

function stepOf(words: string[]): RiskyStep | null {
  const [head, ...rest] = programWords(words);
  if (!head) return null;
  const prog = path.basename(head);
  if (SHELLS.has(prog)) {
    const c = rest.indexOf("-c");
    return c >= 0 && rest[c + 1] ? riskyCommand(rest[c + 1]!) : null;
  }
  if (prog === "eval") return riskyCommand(rest.join(" "));
  switch (prog) {
    case "git":
      return gitStep(rest);
    case "gh": {
      const args = rest.filter((w) => !w.startsWith("-"));
      return args[0] === "pr" && args[1] === "merge"
        ? step("merge", "merging a pull request (gh pr merge)")
        : null;
    }
    case "npm":
    case "pnpm":
    case "yarn":
    case "bun":
      return nodeInstall(prog, rest);
    case "pip":
    case "pip3":
      return pipInstall(prog, rest);
    case "python":
    case "python3":
      return rest[0] === "-m" && /^pip3?$/.test(rest[1] ?? "")
        ? pipInstall("pip", rest.slice(2))
        : null;
    case "uv":
      return rest[0] === "pip" ? pipInstall("uv pip", rest.slice(1)) : namedBy("uv", ["add"], rest);
    case "poetry":
      return namedBy("poetry", ["add"], rest);
    case "cargo":
      return namedBy("cargo", ["add", "install"], rest);
    case "go":
      return namedBy("go", ["get", "install"], rest);
    case "gem":
      return namedBy("gem", ["install"], rest);
    case "bundle":
      return namedBy("bundle", ["add"], rest);
    case "brew":
      return namedBy("brew", ["install", "reinstall"], rest);
    default:
      return null;
  }
}

const QUICK_HINT = /\b(?:git|gh|npm|pnpm|yarn|bun|pip3?|uv|poetry|cargo|go|gem|bundle|brew|eval)\b/;

const HEREDOC = /(?<!<)<<(?!<)(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([A-Za-z_][\w.-]*))/g;
// A heredoc fed to one of these runs as commands, so its body stays checked.
const RUNS_BODY = /(?:^|[\s|;&(`])(?:bash|sh|zsh|dash|fish|ksh|ssh|eval|source|\.)(?=$|[\s|;&)<])/;

/**
 * The command with heredoc bodies taken out: text written into a file or a
 * commit message isn't a command. A body fed to a shell is kept, and so is
 * the rest of the command when a delimiter never closes.
 */
export function withoutHeredocs(cmd: string): string {
  if (!cmd.includes("<<")) return cmd;
  const lines = cmd.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    out.push(line);
    if (RUNS_BODY.test(line)) continue;
    const ends = [...line.matchAll(HEREDOC)].map((m) => ({
      word: m[2] ?? m[3] ?? m[4] ?? "",
      tabs: m[1] === "-",
    }));
    let j = i + 1;
    for (const end of ends) {
      let closed = false;
      while (j < lines.length && !closed) {
        const body = end.tabs ? lines[j]!.replace(/^\t+/, "") : lines[j]!;
        closed = body === end.word;
        j++;
      }
      if (!closed) return [...out, ...lines.slice(i + 1)].join("\n");
    }
    i = j - 1;
  }
  return out.join("\n");
}

/** The risky step a shell command takes, or null. */
export function riskyCommand(cmd: string): RiskyStep | null {
  // Cheap gate first: most commands name none of these tools.
  if (!QUICK_HINT.test(cmd) && !mayInstall(cmd)) return null;
  for (const words of simpleCommands(withoutHeredocs(cmd))) {
    const found = stepOf(words);
    if (found) return found;
  }
  return null;
}

const DEP_KEYS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
  "bundledDependencies",
  "bundleDependencies",
  "overrides",
  "resolutions",
] as const;

function depsOf(json: string | null): string | null {
  try {
    const text = json === null || json.trim() === "" ? "{}" : json;
    const pkg = JSON.parse(text) as Record<string, unknown> & { pnpm?: { overrides?: unknown } };
    // An empty list is the same as none.
    const norm = (v: unknown) =>
      v && typeof v === "object" && Object.keys(v).length === 0 ? null : (v ?? null);
    return JSON.stringify([...DEP_KEYS.map((k) => norm(pkg[k])), norm(pkg.pnpm?.overrides)]);
  } catch {
    return null;
  }
}

const MANIFESTS = /^(?:requirements[^/]*\.txt|pyproject\.toml|Cargo\.toml|go\.mod|Gemfile)$/;
// Templates hold no secrets.
const ENV_FILE = /^\.env(?:\..+)?$/;
const ENV_TEMPLATE = /^\.env\.(?:example|sample|template|dist)$/;

/** Whether edits to this file can ever be risky (so other files are never read). */
export function guardedFile(file: string): boolean {
  const base = path.basename(file);
  return (
    base === "package.json" ||
    MANIFESTS.test(base) ||
    (ENV_FILE.test(base) && !ENV_TEMPLATE.test(base))
  );
}

/**
 * The risky step an edit takes, or null. `before` is null for a new file;
 * `after` is null when the result can't be worked out ahead (then it's risky).
 */
export function riskyEdit(
  file: string,
  before: string | null,
  after: string | null,
): RiskyStep | null {
  if (!guardedFile(file) || before === after) return null;
  const base = path.basename(file);
  if (base === "package.json") {
    const was = depsOf(before);
    const now = after === null ? null : depsOf(after);
    if (was !== null && now !== null && was === now) return null;
    return step("deps", "changing dependencies in package.json");
  }
  return step(ENV_FILE.test(base) ? "env" : "deps", `editing ${base}`);
}

interface TextEdit {
  old_text?: unknown;
  new_text?: unknown;
  replace_all?: unknown;
}

/** An edit list applied as plain text, or null when it can't be (spans, no match). */
function applied(before: string | null, edits: unknown): string | null {
  if (before === null || !Array.isArray(edits)) return null;
  let text = before;
  for (const e of edits as TextEdit[]) {
    if (typeof e?.old_text !== "string" || e.old_text === "") return null;
    const next = typeof e.new_text === "string" ? e.new_text : "";
    if (!text.includes(e.old_text)) return null;
    text =
      e.replace_all === true
        ? text.split(e.old_text).join(next)
        : text.replace(e.old_text, () => next);
  }
  return text;
}

async function readOrNull(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, "utf8");
  } catch {
    return null;
  }
}

type Args = Record<string, unknown>;

function editTargets(args: Args): { file: string; edits: unknown }[] {
  const targets: { file: string; edits: unknown }[] = [];
  if (typeof args.file_path === "string") {
    const flat = typeof args.old_text === "string" ? [args] : args.edits;
    targets.push({ file: args.file_path, edits: flat });
  }
  if (Array.isArray(args.files)) {
    for (const f of args.files as Args[]) {
      if (typeof f?.file_path === "string") targets.push({ file: f.file_path, edits: f.edits });
    }
  }
  if (!args.file_path && !args.files && Array.isArray(args.edits)) {
    for (const e of args.edits as Args[]) {
      if (typeof e?.file_path === "string")
        targets.push({ file: e.file_path, edits: e.edits ?? [e] });
    }
  }
  return targets;
}

/** The risky step a bash, edit or write call takes in `cwd`, or null. */
export async function riskyToolCall(
  name: string,
  args: unknown,
  cwd: string,
): Promise<RiskyStep | null> {
  const a = (args && typeof args === "object" ? args : {}) as Args;
  if (name === "bash") return typeof a.command === "string" ? riskyCommand(a.command) : null;
  if (name === "write") {
    if (typeof a.file_path !== "string" || !guardedFile(a.file_path)) return null;
    const file = path.resolve(cwd, a.file_path);
    return riskyEdit(
      file,
      await readOrNull(file),
      typeof a.content === "string" ? a.content : null,
    );
  }
  if (name === "edit") {
    for (const { file: rel, edits } of editTargets(a)) {
      if (!guardedFile(rel)) continue;
      const file = path.resolve(cwd, rel);
      const before = await readOrNull(file);
      const found = riskyEdit(file, before, applied(before, edits));
      if (found) return found;
    }
  }
  return null;
}
