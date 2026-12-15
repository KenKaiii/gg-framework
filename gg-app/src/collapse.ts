/**
 * Size thresholds that keep one transcript row from ballooning the webview.
 *
 * Virtualization bounds how MANY rows are mounted; these bound how BIG a single
 * mounted row can get. Both are needed: a session of only a few rows still hit
 * `1.5 GB` when one of those rows carried a 43 KB tool dump, because every
 * mounted line of it costs DOM, layout, style, and highlight markup.
 */

/**
 * A fenced block mounts at most this many lines until the reader asks for the
 * rest. The block scrolls inside 420px, so this is several screens of code;
 * only real dumps are cut, and their highlighted tail never reaches the DOM.
 */
export const CODE_MOUNT_LINES = 400;

/**
 * Markdown content above this size renders only its leading blocks until the
 * reader asks for the rest. 8 KB is roughly two screens of prose, so ordinary
 * replies are never touched and only genuine dumps fold.
 */
export const ROW_COLLAPSE_CHARS = 8 * 1024;

export const HTML_FENCE = /^ {0,3}(?:`{3,}|~{3,})[ \t]*html?(?=\s|$)/i;

/** Text of a fenced block, minus the trailing newline the fence leaves behind. */
export function codeLines(text: string): string[] {
  return text.replace(/\n$/, "").split("\n");
}

/**
 * How many leading markdown blocks to mount for oversized content.
 *
 * Always at least one block, so a single enormous block still renders (its own
 * line limit handles the size) rather than leaving an empty row.
 * Blocks are admitted whole: cutting mid-block would corrupt the markdown.
 */
export function visibleBlockCount(blocks: readonly string[], budget = ROW_COLLAPSE_CHARS): number {
  let used = 0;
  for (let index = 0; index < blocks.length; index++) {
    // The preview has its own viewport; its source shouldn't fold the reply.
    if (HTML_FENCE.test(blocks[index])) continue;
    used += blocks[index].length;
    if (used > budget) return Math.max(1, index);
  }
  return blocks.length;
}
