import path from "node:path";

/**
 * What a python, node or similar script would run and overwrite, read from its
 * text. A best guess from its string literals: it finds the plain spellings,
 * not commands built up piece by piece.
 */

/** Programs worth checking when a script names one as a command. */
const PROGRAMS =
  "git|gh|npm|pnpm|yarn|bun|npx|bunx|pip[\\d.]*|python[\\d.]*|uv|poetry|pdm|pipenv|pipx|conda|mamba|cargo|gem|bundle|composer|go|deno|dotnet|brew|apt|apt-get|dnf|yum|apk|make|just|node|tsx|bash|sh|zsh|sudo|env|cd|rm|cp|mv|sed|echo|printf|tee|cat";
const COMMAND_START = new RegExp(
  `^\\s*(?:[A-Za-z_]\\w*=\\S*\\s+)*(?:(?:${PROGRAMS})\\s|(?:\\./|\\.\\./)[\\w./-]+|[\\w./-]+\\.(?:sh|bash)\\b)`,
);
export const PROGRAM = new RegExp(`^(?:.*/)?(?:${PROGRAMS})$`);

const LAUNCHES =
  /child_process|execa|\bzx\b|\bBun\.(?:\$|spawn)|\bDeno\.(?:Command|run)\b|\bsubprocess\b|\bos\.(?:system|popen|exec\w*|spawn\w*)|\bshelljs\b|\bOpen3\b|\b(?:system|popen|proc_open|shell_exec|passthru)\s*\(|\bfrom\s+(?:invoke|fabric|plumbum|sh)\b/;

/** Calls that only show text to someone: a command named inside one never runs. */
const SHOWS =
  /(?:console\.\w+|print|println|printf|puts|(?:logger|logging|log|click|chalk|pc|colors|ora|spinner|p)(?:\.\w+)+|log|info|warn|warning|error|fail|die|abort|bail|sys\.exit|process\.(?:stdout|stderr)\.write|sys\.(?:stdout|stderr)\.write|\w*(?:Error|Exception|Exit)|assert\w*(?:\.\w+)*|expect|describe|it|test|add_argument|option|description|usage|help)\s*\(/y;
const SHOWN_VALUE =
  /\b(?:help|description|usage|message|hint|label|title|detail|text|note|reason|error|epilog)["']?\s*[:=]\s*(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)/gi;

const RUNS_NEXT =
  /(?:\$|\b(?:\w*(?:exec|spawn|run|shell|system|popen|call|check_output|cmd|command)\w*|sh|bash))\s*(?:\(\s*)?f?$/i;

/**
 * Where the quoted text or regular expression starting at `at` ends, or null
 * when nothing quoted starts there. One left open ends with its line.
 */
function quotedEnd(code: string, at: number): number | null {
  const quote = code[at]!;
  if (quote === "/") {
    if (!/[=(,:[!&|?{};]\s*$|\breturn\s*$/.test(code.slice(Math.max(0, at - 12), at))) return null;
    const regex = /^\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\//.exec(
      code.slice(at, at + 400),
    );
    return regex ? at + regex[0].length - 1 : null;
  }
  if (quote !== '"' && quote !== "'" && quote !== "`") return null;
  for (let i = at + 1; i < code.length; i++) {
    const ch = code[i]!;
    if (ch === "\\") i++;
    else if (ch === quote || (ch === "\n" && quote !== "`")) return i;
    else if (ch === "$" && quote === "`" && code[i + 1] === "{") i = closing(code, i + 1);
  }
  return code.length;
}

/** Where the bracket opened at `open` closes, skipping quoted text; the end when it doesn't. */
function closing(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const ch = code[i]!;
    const end = quotedEnd(code, i);
    if (end !== null) i = end;
    else if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if ((ch === ")" || ch === "]" || ch === "}") && --depth === 0) return i;
  }
  return code.length;
}

interface Literal {
  text: string;
  /** Where the opening quote is, and the character after the closing one. */
  start: number;
  end: number;
}

function literals(code: string): Literal[] {
  const found: Literal[] = [];
  for (let i = 0; i < code.length; i++) {
    const end = quotedEnd(code, i);
    if (end === null) continue;
    if (code[i] !== "/") found.push({ text: code.slice(i + 1, end), start: i, end: end + 1 });
    i = end;
  }
  return found;
}

const COMMENT = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|#[^\n]*/y;
const TRIPLE = /"""([\s\S]*?)(?:"""|$)|'''([\s\S]*?)(?:'''|$)/y;

/** The code without comments, docstrings and text that is only shown. */
function runningCode(code: string): string {
  let out = "";
  const at = (pattern: RegExp, i: number): RegExpExecArray | null => {
    pattern.lastIndex = i;
    return pattern.exec(code);
  };
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]!;
    const before = code[i - 1] ?? "\n";
    const triple = ch === '"' || ch === "'" ? at(TRIPLE, i) : null;
    if (triple) {
      // On a line of its own it documents; elsewhere it is a value.
      const text = (triple[1] ?? triple[2] ?? "").replace(/`/g, "'");
      if (!/(?:^|\n)[ \t]*$/.test(out)) out += `\`${text}\``;
      i += triple[0].length - 1;
      continue;
    }
    const end = quotedEnd(code, i);
    if (end !== null) {
      out += code.slice(i, end + 1);
      i = end;
      continue;
    }
    const comment = ch === "/" || (ch === "#" && /\s/.test(before)) ? at(COMMENT, i) : null;
    if (comment) {
      i += comment[0].length - 1;
      continue;
    }
    const shows = /[A-Za-z_]/.test(ch) && !/[\w$]/.test(before) ? at(SHOWS, i) : null;
    if (shows) {
      out += `${shows[0]})`;
      i = closing(code, i + shows[0].length - 1);
      continue;
    }
    out += ch;
  }
  return out.replace(SHOWN_VALUE, "");
}

/** A word as the shell reads it back whole. */
export const quoted = (word: string): string => `'${word.replace(/'/g, "")}'`;

/** The words of an argument list: literals as written, anything else as a stand-in. */
function argumentWords(list: string): string[] {
  const words: string[] = [];
  let rest = list;
  while (rest.trim()) {
    rest = rest.replace(/^[\s,[]+/, "");
    const literal = /^f?(?:"((?:\\.|[^"\\\n])*)"|'((?:\\.|[^'\\\n])*)'|`((?:\\.|[^`\\])*)`)/.exec(
      rest,
    );
    if (literal) {
      words.push(literal[1] ?? literal[2] ?? literal[3] ?? "");
      rest = rest.slice(literal[0].length);
      continue;
    }
    // An options object ends the words; a spread or list may add none.
    const other = /^[^,[\]{}()]+(?:\([^()]*\))?/.exec(rest);
    if (!other) break;
    if (!/^(?:\.\.\.|\*)|\w\s*=/.test(other[0])) words.push("…");
    rest = rest.slice(other[0].length);
    if (/^[\])}]/.test(rest)) break;
  }
  return words;
}

/** Commands a script starts, each as a shell line. */
export function launchedCommands(source: string): string[] {
  if (!LAUNCHES.test(source)) return [];
  const code = runningCode(source);
  const found: string[] = [];
  for (const { text, start, end: stop } of literals(code)) {
    if (PROGRAM.test(text)) {
      // `spawn("git", ["push"])` and `["git", "push"]`.
      const after = code.slice(stop, stop + 600);
      if (!/^\s*,/.test(after)) continue;
      const end = after.search(/[\])]/);
      const words = argumentWords(end < 0 ? after : after.slice(0, end));
      if (words.length > 0) found.push([text, ...words].map(quoted).join(" "));
    } else if (COMMAND_START.test(text)) {
      // Several lines are more often a help text than a command.
      const before = code.slice(Math.max(0, start - 60), start);
      if (!text.trim().includes("\n") || RUNS_NEXT.test(before)) {
        found.push(text.replace(/\\n/g, "\n").replace(/\\(["'`])/g, "$1"));
      }
    }
  }
  // Helpers named after the program: `git("push")`, `npm(["install", name])`.
  for (const match of code.matchAll(/(?<![\w.])(git|gh|npm|pnpm|yarn|pip|uv|cargo|brew)\s*\(/g)) {
    const open = match.index + match[0].length - 1;
    const words = argumentWords(code.slice(open + 1, closing(code, open)).replace(/\].*/s, ""));
    if (words[0] && words[0] !== "…") {
      found.push([match[1]!, ...words.flatMap((w) => w.split(/\s+/))].map(quoted).join(" "));
    }
  }
  return [...new Set(found)];
}

const WRITE_CALL =
  /(?:\bPath\s*\(([^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)|\b([A-Za-z_]\w*))\s*\.write_(?:text|bytes)\s*\(|\b(writeFile|appendFile|outputFile|writeJson|outputJson|createWriteStream|unlink|rm|truncate|copyFile|cp|rename|open|file_put_contents|Bun\.write)(?:Sync)?\s*\(/g;
const NOT_THE_PROJECT = /tmp|temp|\bdist|\bout(?:put|Dir|_dir)?\b|\bbuild|fixture|sandbox/i;

/** A call's arguments, split at the commas outside brackets and quotes. */
function splitArguments(list: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (let i = 0; i < list.length; i++) {
    const ch = list[i]!;
    const end = quotedEnd(list, i);
    if (end !== null) i = end;
    else if (ch === "(" || ch === "[" || ch === "{") i = closing(list, i);
    else if (ch === ",") {
      out.push(list.slice(from, i));
      from = i + 1;
    }
  }
  return [...out, list.slice(from)].map((a) => a.trim());
}

/** File names a saved script writes to, as its write calls spell them. */
export function writtenFiles(source: string): string[] {
  const code = runningCode(source);
  const value = (expr: string): string => {
    if (!/^[A-Za-z_$][\w$]*$/.test(expr)) return expr;
    const set = new RegExp(`(?:^|[\\s;(,])${expr.replace(/\$/g, "\\$")}\\s*(?::[^=\\n]+)?=(?!=)`);
    const at = set.exec(code);
    return at ? code.slice(at.index + at[0].length).split(/;|\n\s*\n|\n(?=\S)/)[0]! : expr;
  };
  return [...code.matchAll(WRITE_CALL)].flatMap((match) => {
    const open = match.index + match[0].length - 1;
    const args = splitArguments(code.slice(open + 1, closing(code, open)));
    const name = match[3];
    // Opening a file only changes it in a writing mode.
    if (name === "open" && !/^(?:mode\s*=\s*)?["'][rbt]*[wax+]/.test(args[1] ?? "")) return [];
    const target = name ? args[/^(?:copyFile|cp|rename)$/.test(name) ? 1 : 0] : match[1];
    const expr = value(target ?? match[2] ?? "");
    if (NOT_THE_PROJECT.test(expr)) return [];
    return literals(expr).flatMap(({ text }) => {
      const base = path.basename(text.trim());
      return base ? [base] : [];
    });
  });
}
