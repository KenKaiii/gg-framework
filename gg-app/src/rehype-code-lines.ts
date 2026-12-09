// Splits each fenced block's highlighted code into one span per line, so CSS can
// number the lines and CodeBlock can mount only the first few hundred of a dump.

interface Node {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

/** The nodes of each line; an element split by a newline continues, re-opened, on the next. */
function toLines(nodes: readonly Node[]): Node[][] {
  const lines: Node[][] = [[]];
  for (const node of nodes) {
    if (node.type === "text") {
      (node.value ?? "").split("\n").forEach((part, i) => {
        if (i > 0) lines.push([]);
        if (part) lines[lines.length - 1]!.push({ type: "text", value: part });
      });
    } else if (node.type === "element") {
      toLines(node.children ?? []).forEach((inner, i) => {
        if (i > 0) lines.push([]);
        if (inner.length) lines[lines.length - 1]!.push({ ...node, children: inner });
      });
    }
  }
  return lines;
}

function lineSpans(code: Node): void {
  const lines = toLines(code.children ?? []);
  // The fence's text ends in a newline: no empty line after it.
  if (lines.length > 1 && lines[lines.length - 1]!.length === 0) lines.pop();
  code.children = lines.map((children) => ({
    type: "element",
    tagName: "span",
    properties: { className: ["code-line"] },
    // Each line keeps its newline, so the block's text (copy, prompts) is unchanged.
    children: [...children, { type: "text", value: "\n" }],
  }));
}

export function rehypeCodeLines() {
  return (tree: Node): void => {
    const visit = (node: Node): void => {
      for (const child of node.children ?? []) {
        if (node.tagName === "pre" && child.tagName === "code") lineSpans(child);
        else visit(child);
      }
    };
    visit(tree);
  };
}
