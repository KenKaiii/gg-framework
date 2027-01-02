/**
 * Conservative read-only command classifier for plan mode.
 *
 * Deny-by-default: false negatives are safe (a read-only command merely stays
 * blocked), false positives are not (a mutating command would slip through).
 * Plan mode gates bash on `isReadOnlyCommand`; anything this function cannot
 * prove is read-only falls back to the existing plan-mode block.
 *
 * A command-name allowlist alone is not proof: several allowlisted utilities
 * mutate through flags (`git branch -D`, `find -delete`, `date -s`,
 * `sort -o file`), take create-shaped operands (`git tag v1`), or execute
 * repo-configured code (`git diff --ext-diff`). Each carries a per-flag
 * policy below.
 */

/** Read-only utilities allowed as the leading command word of every segment. */
const READ_ONLY_COMMANDS: ReadonlySet<string> = new Set([
  "ls",
  "cat",
  "head",
  "tail",
  "wc",
  "grep",
  "egrep",
  "fgrep",
  "rg",
  "find",
  "fd",
  "tree",
  "stat",
  "file",
  "du",
  "df",
  "pwd",
  "echo",
  "printf",
  "which",
  "type",
  "date",
  "whoami",
  "hostname",
  "uname",
  "printenv",
  "sort",
  "uniq",
  "cut",
  "tr",
  "column",
  "nl",
  "comm",
  "diff",
  "basename",
  "dirname",
  "realpath",
  "readlink",
  "jq",
  "yq",
  "strings",
  "mdfind",
  "plutil",
  // No awk: its `system()` built-in is arbitrary shell execution and cannot
  // be screened by flags. Deny-by-default costs a blocked read-only call at
  // worst; allowing it costs plan mode running `rm`.
]);

/** Read-only git subcommands. Everything else (commit, push, …) is rejected. */
const READ_ONLY_GIT_SUBCOMMANDS: ReadonlySet<string> = new Set([
  "status",
  "log",
  "diff",
  "show",
  "branch",
  "remote",
  "tag",
  "describe",
  "blame",
  "ls-files",
  "rev-parse",
  "shortlog",
  "cat-file",
  "config",
  "for-each-ref",
  "reflog",
]);

/**
 * Shell tokens that can hide writes or execute arbitrary commands. If any
 * segment contains one of these, the whole command is rejected.
 */
const DANGEROUS_TOKENS: readonly string[] = [
  ">", // output redirection (covers >>, >|, &>, <> via substring)
  "<>",
  "$(", // command substitution
  "`", // backtick command substitution
  "<(", // process substitution
  ">(",
];

/** Split a command on shell control operators into individual segments. */
export function splitShellCommandSegments(command: string): string[] {
  // Split on ; && || | and newlines. The pipe split also covers |& since the
  // trailing & becomes its own (empty/garbage) segment that fails the allowlist.
  return command
    .split(/(?:&&|\|\||[;|\n])/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

/** `2>/dev/null`, `&>/dev/null` and `2>&1`: the only redirections that cannot write a file. */
const HARMLESS_REDIRECT = /(?:(?:[012]|&)?>>?\s*\/dev\/null|[012]?>&[12])(?=[ \t\n;|&]|$)/y;
/**
 * Variables no earlier command in the line can set. Any other one could turn
 * into a flag the policies never saw: `echo -XDELETE; gh api x $_`.
 */
const FIXED_VARIABLE = "(?:HOME|PWD|USER|TMPDIR|SHELL|PATH|LANG)";
const FIXED_EXPANSION = String.raw`${FIXED_VARIABLE}\b|\{${FIXED_VARIABLE}\}|[?$#]`;
/** A fixed expansion, or a literal `$` (as in the regex `a$|b`). */
const PLAIN_DOLLAR = new RegExp(String.raw`\$(?:${FIXED_EXPANSION}|(?![\w({['"@*!-]))`, "y");
/** The same inside double quotes, where a `$` before a quote is literal. */
const PLAIN_QUOTED_DOLLAR = new RegExp(String.raw`\$(?:${FIXED_EXPANSION}|(?![\w({[@*!-]))`, "y");
/** Characters another shell could act on where bash sees quoted text. */
const QUOTED_OPERATOR = /[|;&<>\n`]|\$\(/;

interface ShellCommands {
  /** Words of each command, with quotes and escapes resolved the way bash does. */
  commands: string[][];
  quotedOperator: boolean;
}

function matchAt(pattern: RegExp, text: string, index: number): number {
  pattern.lastIndex = index;
  return pattern.exec(text)?.[0].length ?? 0;
}

/**
 * Read a command line as bash would, or return null when any part of it could
 * write a file, run in the background or run something not visible as a word.
 */
function readShellCommands(text: string): ShellCommands | null {
  const commands: string[][] = [];
  let words: string[] = [];
  let word: string | null = null;
  let brace: "none" | "open" | "expands" = "none";
  let quotedOperator = false;

  const endWord = (): boolean => {
    if (word === null) return true;
    // `-{delete,x}` becomes flags, and `{push,x}` whole words, after the policies ran.
    const hidesWords = brace === "expands" && (/^[-{$]/.test(word) || words[0] === "git");
    words.push(word);
    word = null;
    brace = "none";
    return !hidesWords;
  };
  const endCommand = (): boolean => {
    const ok = endWord();
    if (words.length > 0) commands.push(words);
    words = [];
    return ok;
  };
  const addQuoted = (quoted: string): void => {
    word = (word ?? "") + quoted;
    quotedOperator ||= QUOTED_OPERATOR.test(quoted);
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]!;
    const next = text[i + 1];
    if (char === "\\") {
      if (next === undefined) return null;
      if (next !== "\n") addQuoted(next);
      i += 1;
    } else if (char === "'") {
      const end = text.indexOf("'", i + 1);
      if (end === -1) return null;
      addQuoted(text.slice(i + 1, end));
      i = end;
    } else if (char === '"') {
      let quoted = "";
      for (i += 1; text[i] !== '"'; i += 1) {
        const inner = text[i];
        if (inner === undefined || inner === "`") return null;
        if (inner === "$" && matchAt(PLAIN_QUOTED_DOLLAR, text, i) === 0) return null;
        if (inner === "\\" && /[$`"\\\n]/.test(text[i + 1] ?? "")) {
          i += 1;
          if (text[i] !== "\n") quoted += text[i];
        } else quoted += inner;
      }
      addQuoted(quoted);
    } else if (char === " " || char === "\t") {
      if (!endWord()) return null;
    } else if (char === ";" || char === "\n") {
      if (!endCommand()) return null;
    } else {
      const redirect =
        char === ">" || char === "&" || (word === null && /[012]/.test(char))
          ? matchAt(HARMLESS_REDIRECT, text, i)
          : 0;
      if (redirect > 0) {
        if (!endWord()) return null;
        i += redirect - 1;
      } else if (char === "|" || (char === "&" && next === "&")) {
        if (!endCommand()) return null;
        if (next === "|" || next === "&") i += 1;
      } else if (char === "<" && next !== undefined && !/[<>(&]/.test(next)) {
        if (!endWord()) return null;
      } else if (/[&<>()`]/.test(char) || (char === "#" && word === null)) {
        // A lone `&`, a write, a subshell, a here-document or a comment: the
        // last two can hold a stray quote that would hide the lines after it.
        return null;
      } else {
        if (char === "$" && matchAt(PLAIN_DOLLAR, text, i) === 0) return null;
        if (char === "{" && brace === "none") brace = "open";
        else if (brace === "open" && (char === "," || (char === "." && next === ".")))
          brace = "expands";
        word = (word ?? "") + char;
      }
    }
  }
  return endCommand() ? { commands, quotedOperator } : null;
}

/** True if any token equals `flag` or is `flag=value`. */
function hasFlag(parts: string[], ...flags: string[]): boolean {
  return parts.some((part) => flags.some((flag) => part === flag || part.startsWith(`${flag}=`)));
}

/** Non-flag tokens of `parts`. */
function positionals(parts: string[]): string[] {
  return parts.filter((part) => !part.startsWith("-"));
}

/**
 * True if any token is a cluster of short flags containing one of `letters`
 * (`-df` = `-d -f`; GNU getopt and git parse-options both accept clusters, so
 * exact-token flag checks alone can be bypassed with `sort -ro`, `date -su`,
 * `git branch -df`). Long flags (`--…`) never match: two leading dashes fail
 * the letter run.
 */
function hasClusteredShortFlag(parts: string[], letters: ReadonlySet<string>): boolean {
  return parts.some((part) => {
    const match = /^-([a-zA-Z]+)\d*$/.exec(part);
    return match !== null && [...match[1]!].some((ch) => letters.has(ch));
  });
}

// --- git subcommand flag policies -------------------------------------------

/** Listing flags that make `git branch`/`git tag` operands filters rather
 *  than create/delete targets. Without one, a positional operand creates. */
const GIT_LIST_FLAGS = ["--list", "-l"];
/** Short-flag letters that make `git branch` mutate or execute (d/D delete, m/M
 *  move, c/C copy, f force, u upstream). `a`/`v` listing letters excluded. */
const GIT_BRANCH_DANGEROUS_LETTERS = new Set(["d", "D", "m", "M", "c", "C", "f", "u"]);
/** Same for `git tag` (d/D delete, f force, a annotate, s sign, u local-user,
 *  m message, e edit). `n`/`l` listing letters excluded. */
const GIT_TAG_DANGEROUS_LETTERS = new Set(["d", "D", "f", "a", "s", "u", "m", "e"]);

function isReadOnlyGitBranch(rest: string[]): boolean {
  if (
    hasFlag(
      rest,
      "-d",
      "-D",
      "--delete",
      "-m",
      "-M",
      "--move",
      "-c",
      "-C",
      "--copy",
      "-f",
      "--force",
      "-u",
      "--set-upstream-to",
      "--unset-upstream",
      "--edit-description",
    ) ||
    hasClusteredShortFlag(rest, GIT_BRANCH_DANGEROUS_LETTERS)
  ) {
    return false;
  }
  return positionals(rest).length === 0 || hasFlag(rest, ...GIT_LIST_FLAGS);
}

function isReadOnlyGitTag(rest: string[]): boolean {
  if (
    hasFlag(
      rest,
      "-d",
      "--delete",
      "-f",
      "--force",
      "-a",
      "--annotate",
      "-s",
      "--sign",
      "-u",
      "--local-user",
      "-m",
      "--message",
      "-e",
      "--edit",
    ) ||
    hasClusteredShortFlag(rest, GIT_TAG_DANGEROUS_LETTERS)
  ) {
    return false;
  }
  return positionals(rest).length === 0 || hasFlag(rest, ...GIT_LIST_FLAGS);
}

function isReadOnlyGitRemote(rest: string[]): boolean {
  const operands = positionals(rest);
  if (operands.length === 0) return true; // bare `git remote [-v]` lists
  const sub = operands[0];
  if (sub === "get-url") return true;
  // `git remote show` contacts the remote (network, askpass helpers);
  // read-only only with --no-query.
  if (sub === "show") return hasFlag(rest, "-n", "--no-query");
  return false; // add, rename, remove, set-url, set-head, prune, update …
}

function isReadOnlyGitReflog(rest: string[]): boolean {
  // `expire` and `delete` rewrite reflog history.
  const sub = positionals(rest)[0];
  return sub !== "expire" && sub !== "delete";
}

function isReadOnlyGit(parts: string[]): boolean {
  // parts[0] === "git"; find the first non-flag token as the subcommand. A
  // global flag with a value (`git -C /tmp branch`) puts the value here and
  // denies — fail-closed, and `-C` escapes the workspace anyway.
  let subcommand = "";
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i];
    if (part.startsWith("-")) continue;
    subcommand = part;
    break;
  }
  if (!READ_ONLY_GIT_SUBCOMMANDS.has(subcommand)) return false;
  const rest = parts.slice(parts.indexOf(subcommand) + 1);
  // `--output=file` writes the result; git also accepts shortened long flags.
  if (rest.some((part) => part.startsWith("--ou"))) return false;
  if (subcommand === "config") {
    // `git config` is read-only only with --get (or --list / --get-all).
    return hasFlag(rest, "--get", "--get-all", "--list", "-l");
  }
  // log/show/diff can execute repo-configured external diff/textconv
  // drivers. The --no- forms (which disable them) stay allowed: exact match.
  if (subcommand === "log" || subcommand === "show" || subcommand === "diff") {
    if (rest.includes("--ext-diff") || rest.includes("--textconv")) return false;
  }
  if (subcommand === "branch") return isReadOnlyGitBranch(rest);
  if (subcommand === "tag") return isReadOnlyGitTag(rest);
  if (subcommand === "remote") return isReadOnlyGitRemote(rest);
  if (subcommand === "reflog") return isReadOnlyGitReflog(rest);
  return true;
}

/** `gh` lookups. Everything else creates, edits, runs, downloads or opens something. */
const READ_ONLY_GH: Readonly<Record<string, readonly string[]>> = {
  repo: ["view", "list"],
  pr: ["view", "list", "diff", "checks", "status"],
  issue: ["view", "list", "status"],
  run: ["view", "list"],
  release: ["view", "list"],
  workflow: ["view", "list"],
  label: ["list"],
  search: ["code", "commits", "issues", "prs", "repos"],
};
/** `gh api` flags that keep it a GET; `-f`, `-F` and `--input` turn it into a POST. */
const GH_API_FLAG = /^(?:--jq|-q|--template|-t|--paginate|--slurp|--include|-i)(?:=|$)/;

function isReadOnlyGh(words: string[]): boolean {
  const [, group = "", action = "", ...rest] = words;
  if (group !== "api") {
    // `--web` opens a browser.
    return (
      Object.hasOwn(READ_ONLY_GH, group) &&
      READ_ONLY_GH[group]!.includes(action) &&
      !rest.some((part) => /^(?:--web(?:=|$)|-[a-zA-Z]*w)/.test(part))
    );
  }
  const args = words.slice(2);
  return args.every((part, i) => {
    if (part === "-H" || part === "--header") return /^accept:/i.test(args[i + 1] ?? "");
    return !part.startsWith("-") || GH_API_FLAG.test(part);
  });
}

/** One regex or replacement character for the delimiter `d`, plus unambiguous `[...]` sets. */
const sedPattern = (d: string): string =>
  String.raw`(?:\[\^?(?:\[:[a-z]+:\]|(?!${d})[^\[\]\\\n])+\]|(?!${d})[^\[\\\n]|\\.)`;
const SED_ADDRESS = String.raw`(?:\d+(?:~\d+)?|\$|/${sedPattern("/")}+/I?)`;
/**
 * The sed commands that only print, select or substitute. Everything else is
 * refused, including GNU's `e` (run a command), `w`/`W` (write a file) and the
 * same letters as `s` flags. A set holding the delimiter (`[/]`) is refused
 * too: a sed that ends it elsewhere could reach a write this missed.
 */
const SED_COMMAND = new RegExp(
  String.raw`\s*(?:${SED_ADDRESS}(?:\s*,\s*(?:${SED_ADDRESS}|[+~]\d+))?)?\s*!?\s*` +
    String.raw`(?:[pdqQ=]|s([/|#,@:])${sedPattern("\\1")}*\1(?:(?!\1)[^\\\n]|\\.)*\1[gpiI\d]*)` +
    String.raw`\s*(?:[;\n]|$)`,
  "y",
);

function isReadOnlySedScript(script: string): boolean {
  let index = 0;
  while (index < script.length) {
    const length = matchAt(SED_COMMAND, script, index);
    if (length === 0) return false;
    index += length;
  }
  return index > 0;
}

function isReadOnlySed(rest: string[]): boolean {
  const scripts: string[] = [];
  const operands: string[] = [];
  for (let i = 0; i < rest.length; i += 1) {
    const part = rest[i]!;
    if (part === "-e" || part === "--expression") scripts.push(rest[(i += 1)] ?? "");
    else if (part.startsWith("--expression=")) scripts.push(part.slice("--expression=".length));
    else if (/^(?:-[nErszu]+|--quiet|--silent|--regexp-extended)$/.test(part)) continue;
    else if (part.startsWith("-") && part !== "-") return false;
    else operands.push(part);
  }
  if (scripts.length === 0) scripts.push(operands[0] ?? "");
  return scripts.every(isReadOnlySedScript);
}

// --- plain-utility flag policies --------------------------------------------

function isReadOnlyUtility(command: string, parts: string[]): boolean {
  const rest = parts.slice(1);
  switch (command) {
    case "date":
      // `-s`/`--set` sets the system clock, also when clustered (`-su`).
      return !hasFlag(rest, "-s", "--set") && !hasClusteredShortFlag(rest, new Set(["s"]));
    case "find":
      // -exec/-ok (and their -dir variants) run arbitrary commands; the rest
      // write files.
      return !rest.some(
        (part) =>
          part === "-delete" ||
          part.startsWith("-exec") ||
          part.startsWith("-ok") ||
          part.startsWith("-fprint") ||
          part === "-fls",
      );
    case "rg":
      // Both run a command (`--pre-glob` only scopes `--pre`).
      return !hasFlag(rest, "--pre", "--hostname-bin");
    case "fd":
      return !rest.some((part) => part.startsWith("--exec") || /^-[a-zA-Z]*[xX]/.test(part));
    case "uniq":
      // A second operand is the OUTPUT file, so nothing that could expand to two.
      return positionals(rest).length <= 1 && positionals(rest).every((p) => /^[\w./-]+$/.test(p));
    case "mdfind":
      // Named flags only: Apple's metadata tools have undocumented ones that write files.
      return rest.every((part) => !part.startsWith("-") || /^-(?:onlyin|name|count|0)$/.test(part));
    case "plutil":
      // Only `-p file` prints; the other modes convert or edit in place.
      return rest.length === 2 && rest[0] === "-p";
    case "printf":
      // `-v` sets a variable that a later command could expand into flags.
      return !rest.some((part) => part.startsWith("-v"));
    case "sort":
      // `-o` writes a file, also clustered or with its value attached (`-ro`,
      // `-oout`). GNU accepts shortened long flags; `--compress-program` runs one.
      return !rest.some((part) => /^(?:-[a-zA-Z]*o|--o|--co)/.test(part));
    case "tree":
      return !rest.some((part) => /^(?:-[a-zA-Z]*o|--o)/.test(part));
    case "yq":
      // -i edits in place; --split-exp/-s write one file per document.
      // `-o`/`-p` take a format, whose letters are not flags (`-ojson`).
      return (
        !hasFlag(rest, "--in-place", "--split-exp") &&
        !rest.some((part) => /^-(?![op])[a-zA-Z]*[is]/.test(part))
      );
    default:
      return true;
  }
}

export function hasUnsafeShellSyntax(segment: string): boolean {
  return DANGEROUS_TOKENS.some((token) => segment.includes(token)) || /&\s*$/.test(segment);
}

function isReadOnlyWords(words: string[]): boolean {
  const command = words[0] ?? "";
  if (command === "git") return isReadOnlyGit(words);
  if (command === "gh") return isReadOnlyGh(words);
  if (command === "sed") return isReadOnlySed(words.slice(1));
  return READ_ONLY_COMMANDS.has(command) && isReadOnlyUtility(command, words);
}

/**
 * Returns true only when every command in the line is provably read-only.
 *
 * Quoting follows bash. Leave `posixShell` off when the line may reach another
 * shell (cmd.exe treats `'a | del b'` as a pipe): quoted operators and
 * redirections are then refused.
 *
 * `allowCd` also accepts `cd dir` before other lookups. Off by default: callers
 * judging a check need to know it ran in the project. Never with git, which
 * runs programs named in the config of whichever repository it lands in.
 */
export function isReadOnlyCommand(
  command: string,
  { posixShell = false, allowCd = false }: { posixShell?: boolean; allowCd?: boolean } = {},
): boolean {
  const parsed = readShellCommands(command);
  if (!parsed || parsed.commands.length === 0) return false;
  if (!posixShell && (parsed.quotedOperator || hasUnsafeShellSyntax(command))) return false;
  const isCd = (words: string[]): boolean => words[0] === "cd";
  const rest = allowCd ? parsed.commands.filter((words) => !isCd(words)) : parsed.commands;
  if (rest.length < parsed.commands.length && rest.some((words) => words[0] === "git"))
    return false;
  return rest.every(isReadOnlyWords);
}

const SLEEP_UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };

/**
 * Total seconds a command sleeps when it does nothing else (`sleep 5`,
 * `sleep 2; sleep 3`), or null when it does any real work.
 *
 * Used to catch a guessed wait on a background process, which now has a real
 * answer in `task_output`'s `wait_ms`. Callers care about the duration because
 * a brief settle before poking a dev server is legitimate, while a long nap is
 * always a guess at a finish time.
 */
export function sleepOnlySeconds(command: string): number | null {
  const segments = splitShellCommandSegments(command.trim());
  if (segments.length === 0) return null;
  let total = 0;
  for (const segment of segments) {
    const match = /^sleep\s+(\d+(?:\.\d+)?)([smhd])?$/.exec(segment.trim());
    if (!match) return null;
    total += Number(match[1]) * (match[2] ? SLEEP_UNIT_SECONDS[match[2]] : 1);
  }
  return total;
}
