// Wraps `@name` in reply text as <gg-mention name="…">, for Markdown's Mention
// to show as an agent chip when the name is a face in the room. Code, links and
// emails (`a@b.com`, `@scope/pkg`) are left alone.

interface Node {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

export const MENTION_TAG = "gg-mention";

/** At the start or after whitespace; a whole word, not part of a path or address. */
const MENTION =
  /(^|\s)@(\p{L}[\p{L}\p{N}_-]*[\p{L}\p{N}_]|\p{L})(?![\p{L}\p{N}_@/-]|\.[\p{L}\p{N}_])/gu;
const SKIP = new Set(["code", "pre", "a", "kbd", "svg", "math", MENTION_TAG]);

function split(text: string): Node[] | null {
  const out: Node[] = [];
  let last = 0;
  for (const match of text.matchAll(MENTION)) {
    const start = match.index! + match[1]!.length;
    if (start > last) out.push({ type: "text", value: text.slice(last, start) });
    out.push({
      type: "element",
      tagName: MENTION_TAG,
      properties: { name: match[2] },
      children: [{ type: "text", value: `@${match[2]}` }],
    });
    last = start + 1 + match[2]!.length;
  }
  if (out.length === 0) return null;
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}

export function rehypeMentions() {
  return (tree: Node): void => {
    const visit = (node: Node): void => {
      if (!node.children) return;
      node.children = node.children.flatMap((child) => {
        if (child.type === "text" && child.value?.includes("@"))
          return split(child.value) ?? [child];
        if (child.type === "element" && SKIP.has(child.tagName ?? "")) return [child];
        visit(child);
        return [child];
      });
    };
    visit(tree);
  };
}
