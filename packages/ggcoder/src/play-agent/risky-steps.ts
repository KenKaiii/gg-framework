import path from "node:path";
import type { PlayRiskyKind } from "@kenkaiiii/gg-protocol";
import { launchedCommands } from "./risky-code.js";

/**
 * Steps a Play coder can't take without the user's yes, checked in code before
 * the tool runs: pushes, merges, branch deletes, installs that name packages,
 * upgrades, and changes to dependency manifests or `.env` files, whether through
 * the edit tools or a shell command. Saved scripts a command runs are read by
 * `risky-scripts.ts`. This guards against a coder's mistakes, not a hostile one.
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
  install: "installs and upgrades",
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

export const SHELLS: ReadonlySet<string> = new Set(["bash", "sh", "zsh", "dash", "fish", "ksh"]);
export const INTERPRETER =
  /^(?:python[\d.]*|node|deno|bun|tsx|ts-node|vite-node|zx|ruby|perl|php)$/;

/** Words that run the command after them: their flags that take a value, and words to skip. */
const WRAPPERS = new Map<string, { values?: readonly string[]; skip?: number }>([
  ...["command", "exec", "nohup", "time", "builtin", "setsid", "caffeinate", "stdbuf"].map(
    (w) => [w, {}] as const,
  ),
  // Shell keywords: the command follows on the same line.
  ...["then", "else", "elif", "do", "if", "while", "until", "!", "{"].map((w) => [w, {}] as const),
  ["sudo", { values: ["-u", "-g"] }],
  ["doas", { values: ["-u"] }],
  ["env", { values: ["-u", "-C"] }],
  ["nice", { values: ["-n"] }],
  ["timeout", { values: ["-s", "-k"], skip: 1 }],
  ["gtimeout", { values: ["-s", "-k"], skip: 1 }],
  ["xargs", { values: ["-I", "-n", "-P", "-L", "-d", "-s", "-E"] }],
]);

/** One simple command: its words (quotes removed) and the files its output is sent to. */
export interface SimpleCommand {
  words: string[];
  writes: string[];
}

export function simpleCommands(cmd: string): SimpleCommand[] {
  const out: SimpleCommand[] = [];
  let words: string[] = [];
  let writes: string[] = [];
  let word = "";
  let inWord = false;
  let quote: '"' | "'" | null = null;
  let redirect: "in" | "out" | null = null;
  const endWord = () => {
    if (inWord) {
      if (redirect === "out") writes.push(word);
      else if (!redirect) words.push(word);
      redirect = null;
    }
    word = "";
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    redirect = null;
    if (words.length > 0 || writes.length > 0) out.push({ words, writes });
    words = [];
    writes = [];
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
      // A backslash before a newline only continues the line.
      if (cmd[++i] === "\n") continue;
      word += cmd[i];
      inWord = true;
    } else if (ch === "#" && !inWord) {
      // A comment: an apostrophe in it must not swallow the lines below.
      while (i + 1 < cmd.length && cmd[i + 1] !== "\n") i++;
    } else if (ch === ">" || ch === "<") {
      // The number in `2>` names a stream; it isn't an argument.
      if (/^\d+$/.test(word)) {
        word = "";
        inWord = false;
      }
      endWord();
      while (/[<>|&]/.test(cmd[i + 1] ?? "")) i++;
      redirect = ch === ">" ? "out" : "in";
    } else if (ch === "&" && cmd[i + 1] === ">") {
      endWord();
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
export function programWords(words: string[]): string[] {
  let i = 0;
  while (i < words.length) {
    const w = words[i]!;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) {
      i++;
      continue;
    }
    const wrapper = WRAPPERS.get(path.basename(w));
    if (!wrapper) break;
    i++;
    while (i < words.length && words[i]!.startsWith("-")) {
      i += wrapper.values?.includes(words[i]!) ? 2 : 1;
    }
    i += wrapper.skip ?? 0;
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

const NODE_INSTALL = new Set(["install", "i", "in", "add", "a", "isntall"]);
const NODE_NOT_INSTALL = new Set(["run", "exec", "x", "dlx", "test", "create", "why", "list"]);
const NODE_VALUE_FLAGS = new Set(["--filter", "-F", "-C", "--dir", "--prefix", "--cwd"]);
// npm's -w takes a workspace's name; pnpm's stands alone and means the root.
const NPM_VALUE_FLAGS = new Set([...NODE_VALUE_FLAGS, "-w", "--workspace"]);
const PIP_VALUE_FLAGS = new Set(["-r", "--requirement", "-c", "--constraint", "-e", "--editable"]);

const NODE_UPGRADE: Readonly<Record<string, readonly string[]>> = {
  npm: ["update", "up", "upgrade", "udpate"],
  pnpm: ["update", "up", "upgrade"],
  yarn: ["up", "upgrade", "upgrade-interactive"],
  bun: ["update", "upgrade"],
};
const NODE_REMOVE: Readonly<Record<string, readonly string[]>> = {
  npm: ["uninstall", "un", "unlink", "remove", "rm", "r"],
  pnpm: ["uninstall", "un", "remove", "rm"],
  yarn: ["remove"],
  bun: ["remove", "rm"],
};
const DEPS_KEY =
  /^(?:(?:dev|peer|optional|bundled?)?dependencies|(?:pnpm\.)?overrides|resolutions)\b/i;
// The rest may ignore an unknown --dry-run and upgrade for real.
const DRY_RUNS = new Set(["npm", "bun", "pip", "pip3", "uv", "poetry", "cargo", "brew"]);

/** An upgrade moves versions even when it names no package, so a bare one counts too. */
function upgrade(
  command: string,
  args: string[],
  valueFlags: ReadonlySet<string> = new Set(),
): RiskyStep | null {
  if (args.includes("--help")) return null;
  if (args.includes("--dry-run") && DRY_RUNS.has(command.split(" ")[0]!)) return null;
  const named = packagesNamed(args, valueFlags);
  return step("install", `upgrading ${named.join(", ") || "packages"} (${command})`);
}

/** Removing a package rewrites the dependency file it was listed in. */
function removal(
  command: string,
  args: string[],
  valueFlags: ReadonlySet<string> = new Set(),
): RiskyStep | null {
  const named = packagesNamed(args, valueFlags);
  return named.length > 0 ? step("deps", `removing ${named.join(", ")} (${command})`) : null;
}

/** npm-check-updates -u, run directly or through npx and the like: rewrites package.json. */
function checkUpdates(words: string[]): RiskyStep | null {
  const at = words.findIndex((w) => /^(?:ncu|npm-check-updates)(?:@.+)?$/.test(path.basename(w)));
  if (at < 0) return null;
  return words.slice(at + 1).some((a) => a === "--upgrade" || /^-[a-z]*u[a-z]*$/.test(a))
    ? step("install", "upgrading packages (npm-check-updates -u)")
    : null;
}

/**
 * Where one of the manager's own subcommands sits, or -1: `pnpm supabase
 * migration up` runs a project's tool, not an upgrade.
 */
function ownVerb(positional: string[], verbs: readonly string[]): number {
  const scoped = /^(?:workspaces?|recursive|global)$/.test(positional[0] ?? "");
  const at = scoped ? positional.findIndex((w) => verbs.includes(w)) : 0;
  if (at < 0 || !verbs.includes(positional[at] ?? "")) return -1;
  return positional.slice(0, at).some((w) => NODE_NOT_INSTALL.has(w)) ? -1 : at;
}

/** npm/pnpm/yarn/bun: an upgrade, a removal, or a dependency set through `npm pkg`. */
function nodeChange(
  manager: string,
  rest: string[],
  positional: string[],
  valueFlags: ReadonlySet<string>,
): RiskyStep | null {
  const after = (verb: string) => rest.slice(rest.indexOf(verb) + 1);
  const up = positional[ownVerb(positional, NODE_UPGRADE[manager] ?? [])];
  if (up) return upgrade(`${manager} ${up}`, after(up), valueFlags);
  const gone = positional[ownVerb(positional, NODE_REMOVE[manager] ?? [])];
  if (gone) return removal(`${manager} ${gone}`, after(gone), valueFlags);
  if (positional[0] === "pkg") {
    return /^(?:set|delete)$/.test(positional[1] ?? "") && positional.some((w) => DEPS_KEY.test(w))
      ? step("deps", `changing dependencies in package.json (${manager} pkg ${positional[1]})`)
      : null;
  }
  if (positional[0] !== "audit") return null;
  if (positional[1] === "fix") return upgrade(`${manager} audit fix`, rest.slice(2), valueFlags);
  return rest.some((a) => /^--fix(?:=|$)/.test(a)) ? upgrade(`${manager} audit --fix`, []) : null;
}

/** npm/pnpm/yarn/bun: a change to what is installed; a bare install only restores. */
function nodeInstall(manager: string, rest: string[]): RiskyStep | null {
  const valueFlags = manager === "npm" ? NPM_VALUE_FLAGS : NODE_VALUE_FLAGS;
  const positional = rest.filter(
    (w, i) => !w.startsWith("-") && !valueFlags.has(rest[i - 1] ?? ""),
  );
  const changed = nodeChange(manager, rest, positional, valueFlags);
  if (changed) return changed;
  const verb = positional.findIndex((w) => NODE_INSTALL.has(w));
  if (verb < 0) return null;
  if (positional.slice(0, verb).some((w) => NODE_NOT_INSTALL.has(w))) return null;
  const at = rest.indexOf(positional[verb]!);
  const named = packagesNamed(rest.slice(at + 1), valueFlags);
  return named.length > 0
    ? step("install", `installing ${named.join(", ")} (${manager} ${positional[verb]})`)
    : null;
}

function pipInstall(label: string, args: string[]): RiskyStep | null {
  if (args[0] !== "install") return null;
  const named = packagesNamed(args.slice(1), PIP_VALUE_FLAGS);
  if (named.length > 0) {
    return step("install", `installing ${named.join(", ")} (${label} install)`);
  }
  return args.some((a) => a === "--upgrade" || /^-[A-Za-z]*U/.test(a))
    ? upgrade(`${label} install --upgrade`, args.slice(1), PIP_VALUE_FLAGS)
    : null;
}

interface ManagerVerbs {
  /** Install when they name a package; bare, they only restore. */
  add?: readonly string[];
  /** Move versions, named or not. */
  up?: readonly string[];
  remove?: readonly string[];
  /** Flags whose value isn't a package. */
  values?: readonly string[];
}

const CONDA: ManagerVerbs = {
  add: ["install"],
  up: ["update", "upgrade"],
  remove: ["remove", "uninstall"],
  values: ["-n", "--name", "-c", "--channel", "-p", "--prefix"],
};
const APT: ManagerVerbs = {
  add: ["install"],
  up: ["upgrade", "full-upgrade", "dist-upgrade"],
  values: ["-t", "-o"],
};
const DNF: ManagerVerbs = { add: ["install"], up: ["upgrade", "update"] };
const PUB: ManagerVerbs = { add: ["add"], up: ["upgrade"], remove: ["remove"] };
const COMPOSER: ManagerVerbs = {
  add: ["require"],
  up: ["update", "upgrade"],
  remove: ["remove"],
};

/** Every other package manager, by program (and first word, where that holds the verbs). */
const MANAGERS = new Map<string, ManagerVerbs>([
  ["uv", { add: ["add"], remove: ["remove"] }],
  ["uv tool", { add: ["install"], up: ["upgrade"] }],
  ["poetry", { add: ["add"], up: ["update"], remove: ["remove"] }],
  ["pdm", { add: ["add"], up: ["update"], remove: ["remove"] }],
  ["pipenv", { add: ["install"], up: ["update", "upgrade"], remove: ["uninstall"] }],
  ["pipx", { add: ["install", "inject"], up: ["upgrade", "upgrade-all"] }],
  ["conda", CONDA],
  ["mamba", CONDA],
  ["micromamba", CONDA],
  [
    "cargo",
    {
      add: ["add", "install", "binstall"],
      up: ["update", "upgrade"],
      remove: ["remove", "rm"],
      values: ["--precise", "--manifest-path"],
    },
  ],
  ["gem", { add: ["install"], up: ["update"] }],
  ["bundle", { add: ["add"], up: ["update"], remove: ["remove"] }],
  ["composer", COMPOSER],
  ["composer global", COMPOSER],
  ["dart pub", PUB],
  ["flutter pub", PUB],
  ["pod", { up: ["update"] }],
  ["swift package", { up: ["update"] }],
  ["dotnet add", { add: ["package"] }],
  ["deno", { add: ["add", "install"], up: ["update"], remove: ["remove", "uninstall"] }],
  ["brew", { add: ["install", "reinstall"], up: ["upgrade"] }],
  ["apt", APT],
  ["apt-get", APT],
  ["dnf", DNF],
  ["yum", DNF],
  ["apk", { add: ["add"], up: ["upgrade"] }],
  ["snap", { add: ["install"], up: ["refresh"] }],
  ["port", { add: ["install"], up: ["upgrade"] }],
  ["choco", { add: ["install"], up: ["upgrade"] }],
  ["winget", { add: ["install"], up: ["upgrade"] }],
  ["scoop", { add: ["install"], up: ["update"] }],
]);

function managerStep(prog: string, rest: string[]): RiskyStep | null {
  const start = rest.findIndex((w) => !/^[-+]/.test(w));
  if (start < 0) return null;
  const args = rest.slice(start);
  for (const [label, [verb, ...names]] of [
    [`${prog} ${args[0]}`, args.slice(1)],
    [prog, args],
  ] as const) {
    const verbs = MANAGERS.get(label);
    if (!verbs || !verb) continue;
    const values = new Set(verbs.values);
    if (verbs.up?.includes(verb)) return upgrade(`${label} ${verb}`, names, values);
    if (verbs.remove?.includes(verb)) return removal(`${label} ${verb}`, names, values);
    if (verbs.add?.includes(verb)) {
      const named = packagesNamed(names, values);
      if (named.length > 0)
        return step("install", `installing ${named.join(", ")} (${label} ${verb})`);
    }
  }
  return null;
}

/** uv lock, sync and pip only move versions when told to upgrade. */
function uvUpgrade(args: string[]): RiskyStep | null {
  if (!/^(?:lock|sync|pip)$/.test(args[0] ?? "")) return null;
  if (!args.some((a) => /^(?:-U|-P|--upgrade|--upgrade-(?:package|group)(?:=.*)?)$/.test(a))) {
    return null;
  }
  return args.includes("--dry-run") || args.includes("--help")
    ? null
    : step("install", `upgrading packages (uv ${args[0]} --upgrade)`);
}

/** Tools that run the program named after them: `npx`, `uv run`, `pnpm exec`. */
const RUNNERS: Readonly<Record<string, { verbs?: RegExp; values?: RegExp }>> = {
  npx: { values: /^(?:-p|--package)$/ },
  bunx: {},
  npm: { verbs: /^(?:exec|x)$/, values: /^(?:-w|--workspace|--prefix|-p|--package)$/ },
  pnpm: { verbs: /^(?:exec|dlx)$/, values: /^(?:-F|--filter|-C|--dir|--package)$/ },
  yarn: { verbs: /^(?:exec|dlx)$/, values: /^(?:--cwd|-p|--package)$/ },
  bun: { verbs: /^x$/ },
  uv: { verbs: /^run$/, values: /^(?:--with|--python|-p|--group|--extra|--project|--directory)$/ },
  poetry: { verbs: /^run$/ },
  pdm: { verbs: /^run$/ },
  pipenv: { verbs: /^run$/ },
  bundle: { verbs: /^exec$/ },
  "cross-env": {},
  dotenv: { values: /^-[ecv]$/ },
};

/** Programs worth following when a manager runs them by name, as in `pnpm tsx x.ts`. */
export const CHILD_RUNNERS: ReadonlySet<string> = new Set([
  ...["tsx", "ts-node", "vite-node", "zx", "node", "turbo", "concurrently"],
  ...["npm-run-all", "npm-run-all2", "run-s", "run-p", "cross-env", "dotenv"],
]);

/** The command a runner starts, or null when `prog` isn't running another program. */
export function unwrapRunner(prog: string, rest: string[]): string[] | null {
  const runner = Object.hasOwn(RUNNERS, prog) ? RUNNERS[prog] : undefined;
  if (!runner) return null;
  let i = 0;
  const flags = () => {
    while (i < rest.length && rest[i]!.startsWith("-")) i += runner.values?.test(rest[i]!) ? 2 : 1;
  };
  flags();
  if (runner.verbs) {
    if (!runner.verbs.test(rest[i] ?? "")) return null;
    i++;
    flags();
  }
  const [name, ...args] = rest.slice(i);
  // `np@latest`, but not the scope in `@changesets/cli`.
  return name ? [name.replace(/(?<=.)@[^/]*$/, ""), ...args] : null;
}

/** Release tools that push unless told not to. */
const PUSHES: Readonly<Record<string, { verb?: RegExp; unless: RegExp }>> = {
  np: { unless: /^--preview$/ },
  "release-it": { unless: /^(?:--dry-run|--no-git(?:\.push)?|--git\.push=false)$/ },
  "semantic-release": { unless: /^(?:--dry-run|-d)$/ },
  bumpp: { unless: /^--no-push$/ },
  lerna: { verb: /^(?:version|publish)$/, unless: /^(?:--no-push|--no-git-tag-version)$/ },
};

function releaseTool(prog: string, rest: string[]): RiskyStep | null {
  const tool = Object.hasOwn(PUSHES, prog) ? PUSHES[prog] : undefined;
  if (!tool || rest.some((a) => tool.unless.test(a) || /^(?:--help|--version)$/.test(a)))
    return null;
  if (tool.verb && !rest.some((a) => tool.verb!.test(a))) return null;
  return step("push", `git push (by ${prog})`);
}

function stepsOf(words: string[]): RiskyStep[] {
  const [head, ...rest] = programWords(words);
  if (!head) return [];
  const prog = path.basename(head);
  if (SHELLS.has(prog)) {
    // -c, or bundled with others as in `bash -lc`.
    const c = rest.findIndex((w) => /^-[a-z]*c$/.test(w));
    return c >= 0 && rest[c + 1] ? riskySteps(rest[c + 1]!) : [];
  }
  if (prog === "eval") return riskySteps(rest.join(" "));
  if (prog === "find") {
    const run = rest.findIndex((w) => /^-(?:exec|execdir|ok|okdir)$/.test(w));
    return run >= 0 ? stepsOf(rest.slice(run + 1)) : [];
  }
  const found = packageOrGitStep(prog, rest) ?? releaseTool(prog, rest);
  if (found) return [found];
  const inner = unwrapRunner(prog, rest);
  return inner ? stepsOf(inner) : [];
}

function packageOrGitStep(prog: string, rest: string[]): RiskyStep | null {
  if (/^pip[\d.]*$/.test(prog)) return pipInstall(prog, rest);
  if (/^python[\d.]*$/.test(prog)) {
    return rest[0] === "-m" && /^pip[\d.]*$/.test(rest[1] ?? "")
      ? pipInstall("pip", rest.slice(2))
      : null;
  }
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
      return checkUpdates(rest) ?? nodeInstall(prog, rest);
    case "npx":
    case "bunx":
    case "ncu":
    case "npm-check-updates":
      return checkUpdates([prog, ...rest]);
    case "uv":
      return (
        (rest[0] === "pip" ? pipInstall("uv pip", rest.slice(1)) : managerStep(prog, rest)) ??
        uvUpgrade(rest)
      );
    case "go": {
      if (rest[0] !== "get" && rest[0] !== "install") return null;
      if (rest[0] === "get" && rest.some((a) => /^-u(?:=|$)/.test(a))) {
        return upgrade("go get -u", rest.slice(1));
      }
      const named = packagesNamed(rest.slice(1), new Set());
      return named.length > 0
        ? step("install", `installing ${named.join(", ")} (go ${rest[0]})`)
        : null;
    }
    case "pacman":
    case "yay":
    case "paru":
      return rest.some((a) => /^-S[yu]*$/.test(a)) ? upgrade(`${prog} -S`, rest) : null;
    default:
      return managerStep(prog, rest);
  }
}

const HEREDOC = /(?<!<)<<(?!<)(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([A-Za-z_][\w.-]*))/g;
// A heredoc fed to one of these runs as commands, so its body stays checked.
const RUNS_BODY = /(?:^|[\s|;&(`])(?:bash|sh|zsh|dash|fish|ksh|ssh|eval|source|\.)(?=$|[\s|;&)<])/;

/** A heredoc's text and the line that opened it. */
interface HeredocBody {
  line: string;
  text: string;
}

/**
 * The command with heredoc bodies taken out: text written into a file or a
 * commit message isn't a command. A body fed to a shell is kept, and so is
 * the rest of the command when a delimiter never closes.
 */
export function splitHeredocs(cmd: string): { rest: string; bodies: HeredocBody[] } {
  const bodies: HeredocBody[] = [];
  if (!cmd.includes("<<")) return { rest: cmd, bodies };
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
      const from = j;
      let closed = false;
      while (j < lines.length && !closed) {
        const body = end.tabs ? lines[j]!.replace(/^\t+/, "") : lines[j]!;
        closed = body === end.word;
        j++;
      }
      bodies.push({ line, text: lines.slice(from, closed ? j - 1 : j).join("\n") });
      if (!closed) return { rest: [...out, ...lines.slice(i + 1)].join("\n"), bodies };
    }
    i = j - 1;
  }
  return { rest: out.join("\n"), bodies };
}

// Scratch copies aren't the project's files.
const TEMP_FILE = /^(?:(?:\/private)?\/(?:tmp|var\/folders)\/|\$\{?TMPDIR\b)/;

// Nor is what a build puts out: `dist/package.json` lists nothing to install.
const BUILT_FILE = /(?:^|\/)(?:dist|out|build|target|coverage|\.next|node_modules)\//;

/** The step of changing a guarded file whose new contents can't be told ahead, or null. */
export function fileStep(file: string): RiskyStep | null {
  return TEMP_FILE.test(file) || BUILT_FILE.test(file) ? null : riskyEdit(file, "", null);
}

/** Values of the loop variables and plain assignments a command sets, by name. */
function shellVariables(commands: readonly SimpleCommand[]): Map<string, string[]> {
  const vars = new Map<string, string[]>();
  for (const { words } of commands) {
    if (words[0] === "for" && words[1] && words[2] === "in") vars.set(words[1], words.slice(3));
    for (const w of words) {
      const set = /^([A-Za-z_]\w*)=(.+)$/.exec(w);
      if (!set) break;
      vars.set(set[1]!, [set[2]!]);
    }
  }
  return vars;
}

const CHANGES_ALL = new Set([
  ...["tee", "sponge", "rm", "unlink", "shred", "truncate", "mv", "ed", "ex"],
]);
const CHANGES_LAST = new Set(["cp", "install", "ln", "rsync"]);
const IN_PLACE = new Set(["sed", "gsed", "perl", "ruby", "yq", "awk", "gawk"]);

/** The files a command changes, as written; `{}` and unnamed ones run by xargs come back as null. */
function changedFiles(words: string[]): (string | null)[] {
  const [head, ...rest] = programWords(words);
  if (!head) return [];
  const prog = path.basename(head);
  if (prog === "find") {
    const run = rest.findIndex((w) => /^-(?:exec|execdir|ok|okdir)$/.test(w));
    if (run >= 0) return changedFiles(rest.slice(run + 1));
    return rest.includes("-delete") ? [null] : [];
  }
  const args = rest.filter((w) => !w.startsWith("-"));
  const changes = (files: string[]) => [
    ...files.map((f) => (f.includes("{}") ? null : f)),
    ...(words.some((w) => path.basename(w) === "xargs") ? [null] : []),
  ];
  if (CHANGES_ALL.has(prog)) return changes(args);
  if (IN_PLACE.has(prog)) {
    const inPlace = rest.some((w) => /^-[a-zA-Z0-9]*i/.test(w) || w.startsWith("--in-place"));
    return inPlace ? changes(args) : [];
  }
  if (CHANGES_LAST.has(prog)) {
    const to = args.at(-1);
    if (args.length < 2 || !to) return [];
    // Into this folder, a copy keeps its own name.
    return to === "." || to === "./" ? args.slice(0, -1) : [to];
  }
  if (prog === "dd") return args.filter((w) => w.startsWith("of=")).map((w) => w.slice(3));
  if (prog === "curl" || prog === "wget") {
    return rest.filter((_, i) => /^(?:-o|-O|--output|--output-document)$/.test(rest[i - 1] ?? ""));
  }
  return [];
}

// Printing isn't writing a file.
const SCRIPT_PRINTS = /\b(?:stdout|stderr)\.write\w*\s*\(/g;
const SCRIPT_WRITES =
  /\bwrite\w*\s*\(|\bappend_?file\w*\s*\(|\bcreateWriteStream\s*\(|\b(?:json|toml|yaml|tomli_w)\.dump\s*\(|\bfile_put_contents\s*\(|\b(?:rename|unlink|remove|rm|copy\w*|move)(?:Sync)?\s*\(|\bopen\s*\([^()\n]*,\s*(?:mode\s*=\s*)?["'][rbt]*[wax+]/i;

// Reading or importing a file isn't changing it, even in a script that writes others.
const SCRIPT_READS = new RegExp(
  [
    /\b(?:require|createRequire|import|readFile|readFileSync|existsSync|statSync|exists|isfile)\s*\((?:[^()]|\([^()]*\))*\)/,
    /\bfrom\s*["'][^"'\n]*["']/,
    /\bopen\s*\((?:[^(),]|\([^()]*\))*(?:,\s*(?:"rb?"|'rb?'|encoding\s*=[^()]*))?\)/,
    /\bPath\s*\([^()]*\)\s*\.(?:read_\w+|exists|is_file)\b/,
  ]
    .map((r) => r.source)
    .join("|"),
  "g",
);

/** Commands a python, node or similar script starts, and guarded files it names when it writes any. */
function scriptSteps(script: string): RiskyStep[] {
  const launched = launchedCommands(script).flatMap(riskySteps);
  const code = script.replace(SCRIPT_PRINTS, "(").replace(SCRIPT_READS, "");
  if (!SCRIPT_WRITES.test(code)) return launched;
  return [...launched, ...writesIn(code)];
}

function writesIn(code: string): RiskyStep[] {
  return [...code.matchAll(/["'`/]([\w.-]+)(?=["'`])/g)].flatMap((m) => fileStep(m[1]!) ?? []);
}

/** Code given to an interpreter on its command line, as in `node -e`. */
function inlineCode(words: string[]): string | null {
  const [head, ...rest] = programWords(words);
  if (!head || !INTERPRETER.test(path.basename(head))) return null;
  const at = rest.findIndex((w) => /^(?:-[a-zA-Z0-9]*[cepr]|--eval|--print|eval)$/.test(w));
  return at >= 0 ? (rest[at + 1] ?? null) : null;
}

/** A heredoc body run as a script: fed to an interpreter, or saved and then run here. */
function bodySteps({ line, text }: HeredocBody, commands: readonly SimpleCommand[]): RiskyStep[] {
  const opened = simpleCommands(line);
  const runs = (words: string[]) => path.basename(programWords(words)[0] ?? "");
  if (opened.some((c) => INTERPRETER.test(runs(c.words)))) return scriptSteps(text);
  const plain = (file: string) => path.normalize(file);
  const saved = new Set(opened.flatMap((c) => [...c.writes, ...changedFiles(c.words)]));
  const names = new Set([...saved].flatMap((f) => (f ? [plain(f)] : [])));
  for (const { words } of commands) {
    const [head, ...rest] = programWords(words);
    if (!head) continue;
    const itself = names.has(plain(head));
    if (!itself && !rest.some((w) => names.has(plain(w)))) continue;
    const prog = path.basename(head);
    if (INTERPRETER.test(prog)) return scriptSteps(text);
    if (SHELLS.has(prog) || prog === "source" || prog === ".") return riskySteps(text);
    if (itself) {
      return /^#!.*\b(?:python|node|deno|bun|ruby|perl|php)/.test(text)
        ? scriptSteps(text)
        : riskySteps(text);
    }
  }
  return [];
}

/** Every risky step a shell command takes; one command line can take several kinds. */
export function riskySteps(cmd: string): RiskyStep[] {
  const { rest, bodies } = splitHeredocs(cmd);
  const commands = simpleCommands(rest);
  const vars = shellVariables(commands);
  // Files handed on by find or xargs are only named elsewhere on the line.
  const mentioned = () => commands.flatMap((c) => c.words);
  const named = (file: string | null): string[] => {
    if (file === null) return mentioned();
    const variable = /^\$\{?([A-Za-z_]\w*)\}?$/.exec(path.basename(file))?.[1];
    return variable ? (vars.get(variable) ?? []) : [file];
  };
  const found = commands.flatMap(({ words, writes }) => {
    const code = inlineCode(words);
    return [
      ...stepsOf(words),
      ...[...writes, ...changedFiles(words)].flatMap(named).flatMap((f) => fileStep(f) ?? []),
      ...(code ? scriptSteps(code) : []),
    ];
  });
  return distinct([...found, ...bodies.flatMap((body) => bodySteps(body, commands))]);
}

export function distinct(steps: RiskyStep[]): RiskyStep[] {
  return [...new Map(steps.map((s) => [`${s.kind} ${s.label}`, s])).values()];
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
