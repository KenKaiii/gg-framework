import { markedMath } from "./chat-math";

// A reply's table as text again, for its Copy Markdown and Copy CSV buttons,
// read from the hast node react-markdown hands the `table` component.

export interface HastNode {
  readonly type: string;
  readonly tagName?: string;
  readonly value?: string;
  readonly properties?: Readonly<Record<string, unknown>>;
  readonly children?: readonly HastNode[];
}

export type Align = "left" | "center" | "right" | null;

export interface TableText {
  readonly header: readonly string[];
  readonly align: readonly Align[];
  readonly rows: readonly (readonly string[])[];
}

/** A cell's text; with `markdown`, inline code, emphasis and links keep their marks. */
function cellText(node: HastNode, markdown: boolean): string {
  if (node.type === "text") return node.value ?? "";
  const inner = (node.children ?? []).map((child) => cellText(child, markdown)).join("");
  if (node.tagName === "code" && !markdown) return markedMath(inner)?.raw ?? inner;
  if (!markdown || node.type !== "element") return inner;
  switch (node.tagName) {
    case "code":
      return markedMath(inner)?.raw ?? `\`${inner}\``;
    case "strong":
      return `**${inner}**`;
    case "em":
      return `*${inner}*`;
    case "del":
      return `~~${inner}~~`;
    case "a": {
      const href = node.properties?.href;
      return typeof href === "string" ? `[${inner}](${href})` : inner;
    }
    case "br":
      return " ";
    default:
      return inner;
  }
}

function elements(node: HastNode | undefined, tag: string): HastNode[] {
  return (node?.children ?? []).filter(
    (child) => child.type === "element" && child.tagName === tag,
  );
}

function readRows(table: HastNode, markdown: boolean): { cells: string[]; align: Align[] }[] {
  const groups = (table.children ?? []).filter(
    (child) => child.tagName === "thead" || child.tagName === "tbody",
  );
  return groups.flatMap((group) =>
    elements(group, "tr").map((row) => {
      const cells = (row.children ?? []).filter((c) => c.tagName === "th" || c.tagName === "td");
      return {
        cells: cells.map((cell) =>
          cellText(cell, markdown)
            .replace(/\s*\n\s*/g, " ")
            .trim(),
        ),
        align: cells.map((cell) => {
          const align = cell.properties?.align;
          return align === "left" || align === "center" || align === "right" ? align : null;
        }),
      };
    }),
  );
}

/** The table's header, alignment and body rows as plain text (marks kept with `markdown`). */
export function tableText(table: HastNode, markdown = false): TableText {
  const [head, ...body] = readRows(table, markdown);
  return {
    header: head?.cells ?? [],
    align: head?.align ?? [],
    rows: body.map((row) => row.cells),
  };
}

/** GFM Markdown: pipes escaped, alignment kept in the separator row. */
export function tableMarkdown({ header, align, rows }: TableText): string {
  const line = (cells: readonly string[]): string =>
    `| ${cells.map((cell) => cell.replace(/\|/g, "\\|")).join(" | ")} |`;
  const rule = header.map((_, i) =>
    align[i] === "center"
      ? ":---:"
      : align[i] === "right"
        ? "---:"
        : align[i] === "left"
          ? ":---"
          : "---",
  );
  return [line(header), `| ${rule.join(" | ")} |`, ...rows.map(line)].join("\n");
}

/** CSV: a cell with a quote, comma or line break is quoted, its quotes doubled. */
export function tableCsv({ header, rows }: TableText): string {
  return [header, ...rows]
    .map((cells) =>
      cells
        .map((cell) => (/[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell))
        .join(","),
    )
    .join("\n");
}

/** A feature comparison: 3+ columns, and every option cell is exactly ✓ or —. */
export function isComparisonTable({ header, rows }: TableText): boolean {
  return (
    header.length >= 3 &&
    rows.length > 0 &&
    rows.every((row) => row.slice(1).every((cell) => cell === "✓" || cell === "—"))
  );
}

/** Marks tables that sit at the top of a reply (not in a list or quote): those get copy buttons. */
export function rehypeTopTables() {
  return (tree: HastNode): void => {
    for (const child of tree.children ?? []) {
      if (child.type === "element" && child.tagName === "table") {
        (child as { properties: Record<string, unknown> }).properties = {
          ...child.properties,
          dataTop: "",
        };
      }
    }
  };
}
