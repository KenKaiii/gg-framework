import fs from "node:fs/promises";
import path from "node:path";
import { launchedCommands, PROGRAM, quoted, writtenFiles } from "./risky-code.js";
import {
  CHILD_RUNNERS,
  fileStep,
  INTERPRETER,
  programWords,
  type RiskyStep,
  riskySteps,
  SHELLS,
  simpleCommands,
  splitHeredocs,
  unwrapRunner,
} from "./risky-steps.js";

/**
 * The risky steps inside files a command runs: shell scripts, node and python
 * scripts, package.json scripts, make and just targets, and whatever those run
 * in turn. Read just before the command, so an edited script is read as it is.
 */

/** Something saved that a command runs. */
interface Saved {
  /** Names it once per check, so scripts that call each other end. */
  id: string;
  /** What the approval card calls it; none for text already on the command line. */
  label: string | null;
  text: string;
  /** The folder it runs in. */
  dir: string;
  /** The file it came from, for paths written relative to it. */
  file?: string;
  /** Python, node and the like, rather than shell. */
  code?: boolean;
}

const MAX_FILES = 60;
const MAX_DEPTH = 6;
const MAX_BYTES = 256 * 1024;

const SHELL_FILE = /\.(?:sh|bash|zsh|command)$/;
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|pl|php)$/;
const INSTALLED = /(?:^|[\\/])(?:node_modules|\.?venv|site-packages|\.git)(?:[\\/]|$)/;
// Built bundles hold the app's own text, and tests name commands as data.
const NOT_A_SCRIPT =
  /(?:^|[\\/])(?:dist|build|out|target|\.next|coverage|__tests__|fixtures?)[\\/]|[._-](?:test|spec)\.\w+$|(?:^|[\\/])test_\w+\.py$/;
const SYSTEM = /^\/(?:usr|bin|sbin|opt|etc|System|Library|Applications)\//;
const SCRIPT_FOLDER =
  /(?:^|[\\/])(?:scripts?|tools?|bin|ci|hack|tasks?|release|\.github)(?:[\\/]|$)/;
const VERSIONED = /^(?:package\.json|Cargo\.toml|pyproject\.toml)$/;
const PREVIEW = /^(?:--dry-run|--help|-h)$/;
const PREVIEWS = /dry[-_ ]?run|--help|argparse|commander|\busage\b/i;

async function readText(file: string): Promise<string | null> {
  try {
    const info = await fs.stat(file);
    if (!info.isFile() || info.size > MAX_BYTES) return null;
    const text = await fs.readFile(file, "utf8");
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

async function isDirectory(dir: string): Promise<boolean> {
  return fs.stat(dir).then(
    (s) => s.isDirectory(),
    () => false,
  );
}

const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];

/** `$DIR/x.sh` and `$(dirname "$0")/x.sh` without the part only the shell knows. */
const pastVariable = (word: string): string | null =>
  /^(?:\$\([^)]*\)|[^/]*\$[^/]*)\/+(.+)$/.exec(word)?.[1] ?? /^\/+(.+)$/.exec(word)?.[1] ?? null;

type Json = Record<string, unknown>;

async function readJson(file: string): Promise<Json | null> {
  const text = await readText(file);
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" ? (value as Json) : null;
  } catch {
    return null;
  }
}

/** Every package.json under `root`, for commands that run in several packages. */
async function packagesUnder(root: string): Promise<string[]> {
  const found: string[] = [];
  let level = [root];
  for (let depth = 0; depth < 4 && level.length > 0 && found.length < 200; depth++) {
    const next: string[] = [];
    for (const dir of level) {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      if (entries.some((e) => e.name === "package.json"))
        found.push(path.join(dir, "package.json"));
      for (const e of entries) {
        if (e.isDirectory() && !e.name.startsWith(".") && !/^(?:node_modules|dist)$/.test(e.name)) {
          next.push(path.join(dir, e.name));
        }
      }
    }
    level = next.slice(0, 300);
  }
  return found;
}

/** The nearest `name` at or above `dir`. */
async function nearest(dir: string, name: string): Promise<string | null> {
  for (let at = dir; ; at = path.dirname(at)) {
    const file = path.join(at, name);
    if ((await readText(file)) !== null) return file;
    if (path.dirname(at) === at) return null;
  }
}

const NODE_DIR_FLAGS = new Set(["-C", "--dir", "--prefix", "--cwd"]);
const NODE_FILTER_FLAGS = new Set(["--filter", "-F", "-w", "--workspace"]);
const EVERY_PACKAGE = new Set(["-r", "--recursive", "--workspaces", "-ws"]);
/** Scripts a manager's own command runs, besides the one it names. */
const LIFECYCLE = new Map<string, readonly string[]>([
  ["install", ["preinstall", "install", "postinstall", "prepare"]],
  ["ci", ["preinstall", "install", "postinstall", "prepare"]],
  ["version", ["preversion", "version", "postversion"]],
  ["publish", ["prepublishOnly", "prepack", "prepare", "postpack", "publish", "postpublish"]],
  ["pack", ["prepack", "prepare", "postpack"]],
]);
const ALIASES = new Map([
  ["i", "install"],
  ["add", "install"],
  ["t", "test"],
  ["tst", "test"],
]);

/** Package scripts called `names` (with their pre and post scripts) in one package.json. */
async function packageScripts(file: string, names: readonly string[]): Promise<Saved[]> {
  const scripts = (await readJson(file))?.scripts;
  if (!scripts || typeof scripts !== "object") return [];
  return names
    .flatMap((n) => [`pre${n}`, n, `post${n}`])
    .flatMap((name) => {
      const text = (scripts as Json)[name];
      if (typeof text !== "string") return [];
      const id = `${file}#${name}`;
      return [{ id, label: `the "${name}" script`, text, dir: path.dirname(file), file }];
    });
}

/** npm, pnpm, yarn and bun: the package scripts the command runs. */
async function managerScripts(prog: string, rest: string[], here: string): Promise<Saved[]> {
  let dir = here;
  const filters: string[] = [];
  const words: string[] = [];
  let every = false;
  for (let i = 0; i < rest.length; i++) {
    const [flag, inline] = rest[i]!.split(/=(.*)/s) as [string, string?];
    if (flag === "--") break;
    if (NODE_DIR_FLAGS.has(flag)) dir = path.resolve(here, inline ?? rest[++i] ?? ".");
    else if (prog === "pnpm" && flag === "-w") continue;
    else if (NODE_FILTER_FLAGS.has(flag)) filters.push(inline ?? rest[++i] ?? "");
    else if (EVERY_PACKAGE.has(flag)) every = true;
    else if (!flag.startsWith("-")) words.push(rest[i]!);
  }
  if (prog === "yarn" && words[0] === "workspace") filters.push(words.splice(0, 2)[1] ?? "");
  if (prog === "yarn" && words[0] === "workspaces") {
    every = true;
    words.splice(0, words[1] === "foreach" ? 2 : 1);
  }
  const verb = words[0] ?? (prog === "yarn" ? "install" : "");
  const asked = /^(?:run|run-script|rum)$/.test(verb) ? words[1] : (ALIASES.get(verb) ?? verb);
  if (!asked) return [];
  const names = [...(LIFECYCLE.get(asked) ?? [asked])];
  if (!every && filters.length === 0) {
    const file = await nearest(dir, "package.json");
    return file ? packageScripts(file, names) : [];
  }
  const files = await packagesUnder(dir);
  const plain = filters.map((f) => path.normalize(f.replace(/^\.\/|\/$/g, "")));
  const named = [];
  for (const file of files) {
    const at = path.dirname(file);
    const name = (await readJson(file))?.name;
    if (plain.some((f) => f === path.normalize(String(name)) || at.endsWith(`${path.sep}${f}`)))
      named.push(file);
  }
  // A pattern such as `./packages/*` or `app...` could mean any of them.
  const chosen = !every && named.length > 0 ? named : files;
  return (await Promise.all(chosen.map((file) => packageScripts(file, names)))).flat();
}

interface Recipe {
  needs: string[];
  lines: string[];
}

/** The targets of a Makefile or justfile, in order. */
function recipes(text: string, just: boolean): Map<string, Recipe> {
  const found = new Map<string, Recipe>();
  let open: Recipe[] = [];
  const rule = just ? /^@?([\w-]+)[^:=]*:(?!=)(.*)$/ : /^([^\s:#=][^:#=]*?)\s*::?(?!=)([^=]*)$/;
  for (const line of text.replace(/\\\r?\n\s*/g, " ").split(/\r?\n/)) {
    const recipe = just ? /^\s+(\S.*)$/.exec(line) : /^\t(.*)$/.exec(line);
    if (recipe) {
      for (const r of open) r.lines.push(recipe[1]!.replace(/^[\s@+-]+/, ""));
      continue;
    }
    if (/^\s*(?:#|$)/.test(line)) continue;
    const head = rule.exec(line);
    open = [];
    if (!head) continue;
    const [needs = "", ...inline] = head[2]!.split(";");
    for (const name of head[1]!.split(/\s+/)) {
      const r = found.get(name) ?? { needs: [], lines: [] };
      r.needs.push(
        ...needs
          .replace(/[|&()]/g, " ")
          .split(/\s+/)
          .filter(Boolean),
      );
      if (inline.length > 0) r.lines.push(inline.join(";").trim());
      found.set(name, r);
      open.push(r);
    }
  }
  return found;
}

/** make and just: the recipes of the targets named, and of what they need. */
async function targetScripts(prog: string, rest: string[], here: string): Promise<Saved[]> {
  const just = prog === "just";
  // make's own `-d` prints debug output and takes no folder.
  const inFolder = just ? /^(?:-d|--working-directory)$/ : /^(?:-C|--directory)$/;
  let dir = here;
  let file: string | null = null;
  const targets: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const w = rest[i]!;
    // A `$(…)` value ends the words early, so a flag can come last without one.
    if (inFolder.test(w)) dir = path.resolve(here, rest[++i] ?? ".");
    else if (/^(?:-f|--file|--makefile|--justfile)$/.test(w)) {
      const named = rest[++i];
      if (named) file = path.resolve(dir, named);
    } else if (/^-[jlIo]$/.test(w) && /^[\d./]/.test(rest[i + 1] ?? "")) i++;
    else if (!w.startsWith("-") && !w.includes("=")) targets.push(w);
  }
  const usual = just
    ? ["justfile", "Justfile", ".justfile"]
    : ["GNUmakefile", "makefile", "Makefile"];
  for (const name of file ? [] : usual) {
    file = just
      ? await nearest(dir, name)
      : (await readText(path.join(dir, name))) !== null
        ? path.join(dir, name)
        : null;
    if (file) break;
  }
  const text = file ? await readText(file) : null;
  if (!file || text === null) return [];
  const vars = new Map(
    [...text.matchAll(/^(?:export\s+)?([A-Za-z_]\w*)\s*[:?]?:?=[ \t]*(.*)$/gm)].map((m) => [
      m[1]!,
      m[2]!.replace(/^(["'])(.*)\1$/, "$2"),
    ]),
  );
  const expand = (line: string): string => {
    let out = line;
    for (let pass = 0; pass < 3; pass++) {
      out = out.replace(just ? /\{\{\s*(\w+)\s*\}\}/g : /\$[({](\w+)[)}]/g, (all, name: string) =>
        name === "MAKE" ? "make" : (vars.get(name) ?? all),
      );
    }
    return just ? out : out.replace(/\$\$/g, "$");
  };
  const all = recipes(text, just);
  const todo = targets.filter((t) => all.has(t));
  if (todo.length === 0)
    todo.push(...[...all.keys()].filter((t) => !t.startsWith(".")).slice(0, 1));
  const found: Saved[] = [];
  const seen = new Set<string>();
  for (let name = todo.shift(); name !== undefined; name = todo.shift()) {
    const recipe = all.get(name);
    if (!recipe || seen.has(name)) continue;
    seen.add(name);
    todo.push(...recipe.needs);
    const label = `the "${name}" ${just ? "recipe" : "target"}`;
    const lines = recipe.lines.map(expand).join("\n");
    found.push({ id: `${file}#${name}`, label, text: lines, dir: path.dirname(file), file });
  }
  return found;
}

const NODE_VALUES =
  /^(?:-r|--require|--import|--loader|--experimental-loader|--env-file|-C|--conditions|--config|--tsconfig|-p|--project|-W|-X)$/;

/** Finds and reads what commands run, from `root` (the project) down. */
class SavedSteps {
  private readonly seen = new Set<string>();
  /** The steps found, by the script they are in. */
  private readonly found = new Map<string, RiskyStep[]>();

  constructor(private readonly root: string) {}

  async run(command: string, dir: string): Promise<RiskyStep[]> {
    await this.shell({ id: "", label: null, text: command, dir }, 0);
    return [...this.found].flatMap(([label, steps]) =>
      unique(steps.map((s) => s.kind)).map((kind) => {
        const [first, ...more] = unique(steps.filter((s) => s.kind === kind).map((s) => s.label));
        const others = more.length > 0 ? ` and ${more.length} more` : "";
        return { kind, label: `${first}${others}, in ${label}` };
      }),
    );
  }

  private inProject(file: string): string {
    const rel = path.relative(this.root, file);
    return rel.startsWith("..") || path.isAbsolute(rel) ? path.basename(file) : rel;
  }

  /** A path as the shell would find it, or as near as its text allows. */
  private places(word: string, from: Saved, here: string): string[] {
    const bases = unique([here, ...(from.file ? [path.dirname(from.file)] : []), this.root]);
    const tail = pastVariable(word);
    return unique([
      ...(word.includes("$") ? [] : bases.map((b) => path.resolve(b, word))),
      ...(tail && !tail.includes("$") ? bases.map((b) => path.resolve(b, tail)) : []),
    ]);
  }

  /** A script file the command names, or null when it isn't one to read. */
  private async file(
    word: string,
    from: Saved,
    here: string,
    as: "shell" | "code" | "any",
  ): Promise<Saved | null> {
    for (const file of this.places(word, from, here)) {
      if (INSTALLED.test(file) || SYSTEM.test(file)) continue;
      const text = await readText(file);
      if (text === null) continue;
      const bang = /^#!.*/.exec(text)?.[0] ?? "";
      const shell = as === "shell" || SHELL_FILE.test(file) || /\b(?:ba|z|da|k)?sh\b/.test(bang);
      const code = !shell && (as === "code" || CODE_FILE.test(file) || bang !== "");
      if (code && NOT_A_SCRIPT.test(path.relative(this.root, file))) return null;
      return { id: file, label: this.inProject(file), text, dir: here, file, code };
    }
    return null;
  }

  /** Everything saved that one command runs. */
  private async refs(words: string[], from: Saved, here: string): Promise<Saved[]> {
    const [head, ...rest] = programWords(words);
    if (!head) return [];
    const prog = path.basename(head);
    const inline = (text: string): Saved => ({ ...from, id: "", text, dir: here, code: false });
    const one = async (word: string | undefined, as: "shell" | "code"): Promise<Saved[]> => {
      const saved = word ? await this.file(word, from, here, as) : null;
      const preview = rest.some((w) => PREVIEW.test(w)) && PREVIEWS.test(saved?.text ?? "");
      return saved && !preview ? [saved] : [];
    };
    if (SHELLS.has(prog)) {
      const c = rest.findIndex((w) => /^-[a-z]*c$/.test(w));
      if (c >= 0) return rest[c + 1] ? [inline(rest[c + 1]!)] : [];
      return one(
        rest.find((w, i) => !/^[-+]/.test(w) && !/^[-+][a-z]*o$/.test(rest[i - 1] ?? "")),
        "shell",
      );
    }
    if (prog === "eval") return [inline(rest.join(" "))];
    if (prog === "source" || prog === ".") return one(rest[0], "shell");
    if (prog === "find") {
      const run = rest.findIndex((w) => /^-(?:exec|execdir|ok|okdir)$/.test(w));
      return run >= 0 ? this.refs(rest.slice(run + 1), from, here) : [];
    }
    if (prog === "make" || prog === "gmake" || prog === "just") {
      return targetScripts(prog, rest, here);
    }
    if (prog === "concurrently") return rest.filter((w) => !w.startsWith("-")).map(inline);
    if (/^(?:npm-run-all\d?|run-[sp])$/.test(prog)) {
      const names = rest.filter((w) => !w.startsWith("-"));
      return (await Promise.all(names.map((n) => managerScripts("npm", ["run", n], here)))).flat();
    }
    if (prog === "turbo") {
      const names = rest.filter((w) => !w.startsWith("-") && w !== "run");
      return (
        await Promise.all(names.map((n) => managerScripts("pnpm", ["-r", "run", n], here)))
      ).flat();
    }
    const inner = unwrapRunner(prog, rest);
    if (inner) return this.refs(inner, from, here);
    if (/^(?:npm|pnpm|yarn|bun)$/.test(prog)) {
      const scripts = await managerScripts(prog, rest, here);
      if (scripts.length > 0) return scripts;
      // `bun x.ts`, `bun run x.ts`, and tools run by name as in `pnpm tsx x.ts`.
      const own = rest.filter((w, i) => !(i === 0 && w === "run"));
      const at = own.findIndex((w) => !w.startsWith("-"));
      if (prog === "bun" && CODE_FILE.test(own[at] ?? "")) return one(own[at], "code");
      return CHILD_RUNNERS.has(own[at] ?? "") ? this.refs(own.slice(at), from, here) : [];
    }
    if (INTERPRETER.test(prog)) return this.interpreted(prog, rest, from, here, one);
    if (!/[\\/]/.test(head)) return [];
    const saved = await this.file(head, from, here, "any");
    if (!saved) return [];
    return one(head, saved.code ? "code" : "shell");
  }

  private async interpreted(
    prog: string,
    rest: string[],
    from: Saved,
    here: string,
    one: (word: string | undefined, as: "code") => Promise<Saved[]>,
  ): Promise<Saved[]> {
    const args = prog === "deno" && rest[0] === "run" ? rest.slice(1) : rest;
    if (args.includes("--test")) return [];
    const code = args.findIndex((w) => /^(?:-[a-zA-Z0-9]*[cepr]|--eval|--print|eval)$/.test(w));
    const first = args.findIndex(
      (w, i) => !w.startsWith("-") && !NODE_VALUES.test(args[i - 1] ?? ""),
    );
    if (/^python/.test(prog) && args[0] === "-m" && args[1]) {
      const module = args[1].replace(/\./g, "/");
      const [found] = await one(`${module}.py`, "code");
      return found ? [found] : one(`${module}/__main__.py`, "code");
    }
    if (code >= 0 && args[code + 1] && (first < 0 || code < first) && args[code] !== "-r") {
      return [{ ...from, id: "", text: args[code + 1]!, dir: here, code: true }];
    }
    return one(args[first], "code");
  }

  /** Adds what a saved text does itself; steps on the command line are named elsewhere. */
  private add({ label }: Saved, steps: readonly RiskyStep[]): void {
    if (label && steps.length > 0)
      this.found.set(label, [...(this.found.get(label) ?? []), ...steps]);
  }

  private async visit(saved: Saved, depth: number): Promise<void> {
    if (saved.id) {
      if (this.seen.has(saved.id) || this.seen.size >= MAX_FILES) return;
      this.seen.add(saved.id);
    }
    if (depth > MAX_DEPTH) return;
    if (saved.code) await this.code(saved, depth);
    else {
      this.add(saved, riskySteps(saved.text));
      await this.shell(saved, depth);
    }
  }

  private async shell(from: Saved, depth: number): Promise<void> {
    const { rest, bodies } = splitHeredocs(from.text);
    const helpers = new Set(
      [...rest.matchAll(/^\s*(?:function\s+)?([\w-]+)\s*\(\)|^\s*function\s+([\w-]+)/gm)].map(
        (m) => m[1] ?? m[2],
      ),
    );
    let here = from.dir;
    for (const { words: written } of simpleCommands(rest)) {
      let words = written;
      const [head, to] = programWords(words);
      // A helper such as `run_step "Git" brew install git` runs the words it's given.
      const at = helpers.has(head) ? words.findIndex((w, i) => i > 0 && PROGRAM.test(w)) : -1;
      if (at > 0) {
        words = words.slice(at);
        this.add(from, riskySteps(words.map(quoted).join(" ")));
      }
      if ((head === "cd" || head === "pushd") && to) {
        for (const dir of this.places(to, from, here)) {
          if (!(await isDirectory(dir))) continue;
          here = dir;
          break;
        }
        continue;
      }
      for (const saved of await this.refs(words, from, here)) await this.visit(saved, depth + 1);
    }
    for (const { line, text } of bodies) {
      const fed = simpleCommands(line).some(({ words }) =>
        INTERPRETER.test(path.basename(programWords(words)[0] ?? "")),
      );
      if (fed) await this.visit({ ...from, id: "", text, dir: here, code: true }, depth + 1);
    }
  }

  private async code(from: Saved, depth: number): Promise<void> {
    const commands = launchedCommands(from.text);
    const files = writtenFiles(from.text).filter(
      // A script that never names dependencies only bumps the version or the like.
      (f) => !VERSIONED.test(f) || /dependencies|overrides|resolutions/i.test(from.text),
    );
    this.add(from, [...commands.flatMap(riskySteps), ...files.flatMap((f) => fileStep(f) ?? [])]);
    for (const text of commands) await this.shell({ ...from, text, code: false }, depth);
    if (!from.file || !SCRIPT_FOLDER.test(path.dirname(this.inProject(from.file)))) return;
    // Helpers a script keeps beside it do its work.
    for (const m of from.text.matchAll(
      /(?:\bfrom|\bimport|\brequire\s*\()\s*\(?["'](\.[^"'\n]+)["']/g,
    )) {
      const at = path.resolve(path.dirname(from.file), m[1]!);
      for (const file of [at, `${at}.ts`, `${at}.js`, `${at}.mjs`, at.replace(/js$/, "ts")]) {
        const saved = CODE_FILE.test(file) ? await this.file(file, from, from.dir, "code") : null;
        if (!saved) continue;
        await this.visit(saved, depth + 1);
        break;
      }
    }
  }
}

/** The risky steps in saved files that `command`, run in `dir` of the project at `root`, would take. */
export function savedSteps(command: string, dir: string, root: string): Promise<RiskyStep[]> {
  return new SavedSteps(root).run(command, dir);
}

/** The folder a shell left in `dir` would be in after `command`. */
export async function folderAfter(command: string, dir: string): Promise<string> {
  let here = dir;
  for (const { words } of simpleCommands(splitHeredocs(command).rest)) {
    const [head, to] = programWords(words);
    if (head !== "cd" || !to || to.includes("$")) continue;
    const next = path.resolve(here, to);
    if (await isDirectory(next)) here = next;
  }
  return here;
}
