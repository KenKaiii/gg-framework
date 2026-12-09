// Math in replies: `$…$`, `$$…$$`, `\(…\)`, `\[…\]` and ```math. Markdown would
// mangle TeX first (`\(` loses its backslash, `$a_1$ … $b_1$` turns italic), so
// math is found in a block's source before parsing and handed over as an inline
// code span starting with a private marker, which the `code` component renders.

/** Starts an inline code span holding inline math. */
export const MATH_INLINE = "";
/** Starts an inline code span holding display math. */
export const MATH_DISPLAY = "";

/** A marked code span's TeX and how it was written, or null for ordinary code. */
export function markedMath(text: string): { tex: string; raw: string; display: boolean } | null {
  const mark = text[0];
  if (mark !== MATH_INLINE && mark !== MATH_DISPLAY) return null;
  const tex = text.slice(1).trim();
  const display = mark === MATH_DISPLAY;
  return { tex, raw: display ? `$$${tex}$$` : `$${tex}$`, display };
}

/** An inline code span that carries `body` exactly, whatever backticks it holds. */
function codeSpan(body: string): string {
  const longest = Math.max(0, ...(body.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${body}${body.endsWith("`") ? " " : ""}${fence}`;
}

/** Where `close` ends the math opened before `from`, skipping `\x` escapes; -1 if it never does. */
function closing(source: string, from: number, close: string): number {
  for (let at = from; at < source.length; at++) {
    if (source.startsWith(close, at)) return at;
    if (source[at] === "\\" && close.startsWith("$")) at++;
  }
  return -1;
}

/** `$tex$`: no space just inside either `$`, no digit right after the closing one ($5 and $10). */
function dollarEnd(source: string, from: number): number {
  const first = source[from];
  if (first === undefined || /\s/.test(first)) return -1;
  for (let at = from; at < source.length; at++) {
    const char = source[at];
    if (char === "\\") {
      at++;
      continue;
    }
    if (char === "\n" && source[at + 1] === "\n") return -1;
    if (char !== "$") continue;
    if (/\s/.test(source[at - 1] ?? "") || /\d/.test(source[at + 1] ?? "")) return -1;
    return at;
  }
  return -1;
}

const FENCE_OPEN = /^[ \t>*+\-\d.)]*?(`{3,}|~{3,})/;
const WHOLE_BLOCK = /^\s*(\$\$|\\\[)([\s\S]*?)(\$\$|\\\])\s*$/;

/** One line of text, outside fences: math becomes marked code spans; code spans stay as they are. */
function markLine(line: string): string {
  const table = /^\s*\|/.test(line);
  const span = (tex: string, display: boolean): string =>
    codeSpan(`${display ? MATH_DISPLAY : MATH_INLINE}${table ? tex.replace(/\|/g, "\\|") : tex}`);
  let out = "";
  let at = 0;
  while (at < line.length) {
    const char = line[at]!;
    if (char === "`") {
      const run = /^`+/.exec(line.slice(at))![0];
      const end = line.indexOf(run, at + run.length);
      const stop = end === -1 ? at + run.length : end + run.length;
      out += line.slice(at, stop);
      at = stop;
      continue;
    }
    if (char === "\\") {
      const next = line[at + 1];
      const close = next === "(" ? "\\)" : next === "[" ? "\\]" : null;
      if (close) {
        const end = closing(line, at + 2, close);
        const tex = end === -1 ? "" : line.slice(at + 2, end).trim();
        if (tex) {
          out += span(tex, next === "[");
          at = end + 2;
          continue;
        }
      }
      out += line.slice(at, at + 2);
      at += 2;
      continue;
    }
    if (char === "$") {
      if (line[at + 1] === "$") {
        const end = closing(line, at + 2, "$$");
        const tex = end === -1 ? "" : line.slice(at + 2, end).trim();
        if (tex) {
          out += span(tex, true);
          at = end + 2;
          continue;
        }
        out += "$$";
        at += 2;
        continue;
      }
      const end = dollarEnd(line, at + 1);
      if (end !== -1) {
        out += span(line.slice(at + 1, end), false);
        at = end + 1;
        continue;
      }
    }
    out += char;
    at++;
  }
  return out;
}

/**
 * A block's markdown with its math marked. A block that is only `$$…$$` or
 * `\[…\]` becomes a ```math fence; fenced code is left alone.
 */
/** A block that is only `$$…$$` or `\\[…\\]`, both delimiters present: a finished formula. */
export function isMathBlock(block: string): boolean {
  const whole = WHOLE_BLOCK.exec(block);
  return whole !== null && (whole[1] === "$$") === (whole[3] === "$$") && whole[2]!.trim() !== "";
}

export function markMath(block: string): string {
  if (!/[$\\]/.test(block)) return block;
  const whole = WHOLE_BLOCK.exec(block);
  if (whole && isMathBlock(block)) {
    const tex = whole[2]!.trim();
    const longest = Math.max(2, ...(tex.match(/`+/g) ?? []).map((run) => run.length));
    const fence = "`".repeat(longest + 1);
    return `${fence}math\n${tex}\n${fence}`;
  }
  const lines = block.split("\n");
  const out: string[] = [];
  let fence: string | null = null;
  // Inline math may wrap onto the next line within a paragraph: mark per paragraph, not per line.
  let run: string[] = [];
  const flush = (): void => {
    if (run.length) out.push(...markLine(run.join("\n")).split("\n"));
    run = [];
  };
  for (const line of lines) {
    if (fence) {
      out.push(line);
      if (line.trim().startsWith(fence)) fence = null;
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open) {
      flush();
      fence = open[1]!;
      out.push(line);
      continue;
    }
    if (line.trim() === "") {
      flush();
      out.push(line);
      continue;
    }
    // Table rows each mark alone: a row's pipes must not be read across rows.
    if (/^\s*\|/.test(line)) {
      flush();
      out.push(markLine(line));
      continue;
    }
    run.push(line);
  }
  flush();
  return out.join("\n");
}

const MARKED_SPAN = /(`+)[\uE000\uE001][\s\S]*?\1/g;
const MATH_FENCE = /^(`{3,})math\n[\s\S]*\n\1$/;

/**
 * Applies `fix` (turning a model's literal `\\n` into newlines) to everything but
 * the math markMath found: TeX is full of `\\nabla`, `\\neq` and `\\nu`.
 */
export function outsideMath(marked: string, fix: (text: string) => string): string {
  if (MATH_FENCE.test(marked)) return marked;
  let out = "";
  let last = 0;
  for (const match of marked.matchAll(MARKED_SPAN)) {
    out += fix(marked.slice(last, match.index)) + match[0];
    last = match.index! + match[0].length;
  }
  return out + fix(marked.slice(last));
}
