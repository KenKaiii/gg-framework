/** Which composer menu a typed word opens: commands, files or skills. */
export type MenuTrigger = "/" | "@" | "$";

/** The menu word at the caret: `text.slice(from, to)` is the trigger plus its word. */
export interface MenuToken {
  trigger: MenuTrigger;
  query: string;
  from: number;
  to: number;
}

// How far either side of the caret a token is looked for.
const REACH = 1024;
const FILE_CHAR = /[\p{L}\p{N}._/:-]/u;
const NAME_CHAR = /[\p{L}\p{N}._:-]/u;
const OPENS_AFTER = /[\s([{>]/;

/** True when `pos` sits inside an open ``` fence (fences count only at a line's start). */
export function inCodeFence(text: string, pos: number): boolean {
  let fences = 0;
  let from = 0;
  for (;;) {
    const s = text.indexOf("```", from);
    if (s < 0 || s + 3 > pos) break;
    let i = s - 1;
    while (i >= 0 && text[i] !== "\n" && /\s/.test(text[i] ?? "")) i--;
    if (i < 0 || text[i] === "\n") fences++;
    const nl = text.indexOf("\n", s + 3);
    if (nl < 0) break;
    from = nl + 1;
  }
  return fences % 2 === 1;
}

function startsWord(text: string, at: number): boolean {
  return at === 0 || OPENS_AFTER.test(text[at - 1] ?? "");
}

function wordEnd(text: string, caret: number, chars: RegExp): number {
  let end = caret;
  const limit = Math.min(text.length, caret + REACH);
  while (end < limit && chars.test(text[end] ?? "")) end++;
  return end;
}

/**
 * The `/command`, `@file` or `$skill` word the caret is in, or null. A trigger
 * opens only at a line's start or after whitespace or `( [ { >`, never inside a
 * code fence, and `$` followed by a digit is a price, not a skill.
 */
export function menuToken(text: string, caret: number): MenuToken | null {
  const at0 = Math.max(0, Math.min(caret, text.length));
  const lo = Math.max(0, at0 - REACH);
  const lineStart = Math.max(lo, text.lastIndexOf("\n", at0 - 1) + 1);
  let at = at0;
  while (at > lineStart && FILE_CHAR.test(text[at - 1] ?? "")) at--;
  const trigger = text[at - 1];
  if ((trigger === "@" || trigger === "$") && at - 1 >= lineStart && startsWord(text, at - 1)) {
    const from = at - 1;
    const to = wordEnd(text, at0, FILE_CHAR);
    if (trigger === "$" && /^\p{N}/u.test(text.slice(at, to))) return null;
    if (inCodeFence(text, from)) return null;
    return { trigger, query: text.slice(at, at0), from, to };
  }
  // A command word: no `/` inside it, so a path like `src/app` never opens it.
  let s = at0;
  while (s > lineStart && NAME_CHAR.test(text[s - 1] ?? "")) s--;
  const from = s - 1;
  if (from >= lineStart && text[from] === "/" && startsWord(text, from)) {
    if (inCodeFence(text, from)) return null;
    return { trigger: "/", query: text.slice(s, at0), from, to: wordEnd(text, at0, NAME_CHAR) };
  }
  return null;
}

interface Named {
  name: string;
  aliases?: readonly string[];
}

/** Names (or aliases) that start with the query first, then ones that contain it. */
export function filterByName<T extends Named>(list: readonly T[], query: string): T[] {
  const q = query.toLowerCase();
  if (!q) return [...list];
  const starts: T[] = [];
  const holds: T[] = [];
  for (const item of list) {
    const names = [item.name, ...(item.aliases ?? [])].map((n) => n.toLowerCase());
    if (names.some((n) => n.startsWith(q))) starts.push(item);
    else if (names.some((n) => n.includes(q))) holds.push(item);
  }
  return [...starts, ...holds];
}

/** Where a known `/command` sits in the text: `from` is the `/`, `to` ends the name. */
export interface CommandSpan {
  from: number;
  to: number;
  name: string;
}

/** Every known `/command` word in the text, outside code fences, in order. */
export function commandSpans(text: string, names: ReadonlySet<string>): CommandSpan[] {
  const spans: CommandSpan[] = [];
  const re = /\/([\p{L}\p{N}._:-]+)/gu;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const from = m.index;
    let word = m[1] ?? "";
    // A `/` right after the word makes it a path, not a command.
    if (text[from + m[0].length] === "/") continue;
    if (!startsWord(text, from)) continue;
    word = word.replace(/[.:,]+$/, "");
    if (!word || !names.has(word.toLowerCase())) continue;
    if (inCodeFence(text, from)) continue;
    spans.push({ from, to: from + 1 + word.length, name: word });
  }
  return spans;
}

/**
 * The agent only runs a command that starts the message. A message that names
 * one mid-sentence becomes `/name <the rest>`; anything else is returned as is.
 */
export function hoistCommand(text: string, names: ReadonlySet<string>): string {
  const lead = /^\/([\p{L}\p{N}._:-]+)/u.exec(text);
  if (lead && names.has((lead[1] ?? "").toLowerCase())) return text;
  const span = commandSpans(text, names)[0];
  if (!span) return text;
  const head = text.slice(0, span.from).replace(/[ \t]+$/, "");
  const tail = text.slice(span.to).replace(/^[ \t]+/, "");
  const joined =
    head && tail && !/\s$/.test(head) && !/^\s/.test(tail) ? `${head} ${tail}` : head + tail;
  const rest = joined.trim();
  return rest ? `/${span.name} ${rest}` : `/${span.name}`;
}
