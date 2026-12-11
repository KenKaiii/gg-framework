/** Selected chat text as a Markdown quote for the draft, ending in a blank line. */
export function toQuote(text: string): string {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .replace(/^\n+|\s+$/g, "")
    .split("\n");
  return `${lines.map((line) => (line.trim() ? `> ${line}` : ">")).join("\n")}\n\n`;
}

// Places a selection never offers Quote: anything the user types into.
const EDITABLE = "input, textarea, select, [contenteditable=''], [contenteditable='true']";

function elementOf(node: Node | null): Element | null {
  if (!node) return null;
  return node instanceof Element ? node : node.parentElement;
}

/** The selected text when the whole selection sits inside `root` and outside any input; else null. */
export function selectedTextIn(selection: Selection | null, root: Element | null): string | null {
  if (!selection || !root || selection.isCollapsed || selection.rangeCount === 0) return null;
  const text = selection.toString();
  if (!text.trim()) return null;
  for (const node of [selection.anchorNode, selection.focusNode]) {
    const el = elementOf(node);
    if (!el || !root.contains(el) || el.closest(EDITABLE)) return null;
  }
  return text;
}

/** Where the bar goes: just under the selection's end, flipped above it near the bottom, kept on screen. */
export function barPosition(
  end: { left: number; right: number; top: number; bottom: number },
  bar: { width: number; height: number },
  viewport: { width: number; height: number },
  gap = 6,
): { left: number; top: number } {
  const margin = 8;
  const left = Math.min(
    Math.max(end.right - bar.width / 2, margin),
    viewport.width - bar.width - margin,
  );
  const below = end.bottom + gap;
  const top = below + bar.height + margin > viewport.height ? end.top - gap - bar.height : below;
  return { left, top: Math.max(top, margin) };
}
