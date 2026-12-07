// Mermaid flowcharts and sequence diagrams drawn as ASCII box art on a character grid, the
// Feature map's way: wires are direction bits per cell, so joints and crossings draw themselves.
// Pure and DOM-free: MermaidBlock.tsx paints what this lays out.

/** What a cell is, for its ink: 0 blank, then wire, arrowhead, box line, label, edge label. */
export const KIND = { none: 0, wire: 1, arrow: 2, box: 3, text: 4, label: 5 } as const;
type Kind = (typeof KIND)[keyof typeof KIND];

export interface Hit {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Diagram {
  readonly kind: "flowchart" | "sequence";
  readonly title: string;
  readonly cols: number;
  readonly rows: number;
  /** One string per row, each `cols` long. */
  readonly lines: readonly string[];
  /** `KIND` per cell, row-major. */
  readonly kinds: Uint8Array;
  /** Owners per cell, row-major: the nodes, edges, participants or messages it draws. */
  readonly owners: readonly (readonly string[])[];
  /** Hover targets, in cells. */
  readonly hits: readonly Hit[];
  /** Loops that a top-down drawing can't route, read out as lines under it. */
  readonly loops: readonly string[];
  /** Steps (flowchart) or messages (sequence), for the accessible name. */
  readonly count: number;
  /** What hovering `id` lights: itself and what it's wired to. */
  related(id: string): ReadonlySet<string>;
}

export class DiagramError extends Error {}

/** Bigger than this reads better as source than as a squeezed drawing. */
const MAX_NODES = 80;
const MAX_COLS = 240;
const MAX_ROWS = 320;
/** Long labels wrap inside their box at this width. */
const WRAP = 36;

const NO_OWNERS: readonly string[] = [];

// ── The grid ────────────────────────────────────────────────

const U = 1;
const R = 2;
const D = 4;
const L = 8;
const JOINT: Readonly<Record<number, string>> = {
  1: "│",
  4: "│",
  5: "│",
  2: "─",
  8: "─",
  10: "─",
  3: "└",
  6: "┌",
  12: "┐",
  9: "┘",
  7: "├",
  14: "┬",
  13: "┤",
  11: "┴",
  15: "┼",
};
type Stroke = "solid" | "dotted" | "thick";
const STROKE: Record<Stroke, { v: string; h: string }> = {
  solid: { v: "│", h: "─" },
  dotted: { v: "┆", h: "┄" },
  thick: { v: "┃", h: "━" },
};

class Grid {
  readonly ch: string[][];
  readonly kind: Kind[][];
  readonly own: string[][][];
  readonly bits: number[][];
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.ch = Array.from({ length: h }, () => Array<string>(w).fill(" "));
    this.kind = Array.from({ length: h }, () => Array<Kind>(w).fill(KIND.none));
    this.own = Array.from({ length: h }, () => Array.from({ length: w }, () => [] as string[]));
    this.bits = Array.from({ length: h }, () => Array<number>(w).fill(0));
  }
  private inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  put(x: number, y: number, c: string, k: Kind, owner: string): void {
    if (!this.inside(x, y)) return;
    this.ch[y]![x] = c;
    this.kind[y]![x] = k;
    this.own[y]![x] = [owner];
  }
  text(x: number, y: number, s: string, k: Kind, owner: string): void {
    [...s].forEach((c, i) => this.put(x + i, y, c, k, owner));
  }
  addOwner(x: number, y: number, owner: string): void {
    if (!this.inside(x, y)) return;
    const list = this.own[y]![x]!;
    if (!list.includes(owner)) list.push(owner);
  }
  private bit(x: number, y: number, b: number, owner: string): void {
    if (!this.inside(x, y)) return;
    this.bits[y]![x]! |= b;
    this.addOwner(x, y, owner);
  }
  vline(x: number, y1: number, y2: number, owner: string): void {
    for (let y = Math.min(y1, y2); y < Math.max(y1, y2); y++) {
      this.bit(x, y, D, owner);
      this.bit(x, y + 1, U, owner);
    }
  }
  hline(x1: number, x2: number, y: number, owner: string): void {
    for (let x = Math.min(x1, x2); x < Math.max(x1, x2); x++) {
      this.bit(x, y, R, owner);
      this.bit(x + 1, y, L, owner);
    }
  }
  /** Turn wire bits into box-drawing joints; a run owned only by dotted or thick edges takes their stroke. */
  settle(stroke: (owner: string) => Stroke = () => "solid"): void {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const b = this.bits[y]![x]!;
        if (!b || this.kind[y]![x] !== KIND.none) continue;
        let c = JOINT[b] ?? "┼";
        const strokes = new Set(this.own[y]![x]!.map(stroke));
        const only = strokes.size === 1 ? [...strokes][0]! : "solid";
        if (only !== "solid" && (c === "│" || c === "─")) c = STROKE[only][c === "│" ? "v" : "h"];
        this.ch[y]![x] = c;
        this.kind[y]![x] = KIND.wire;
      }
    }
  }
  /** The drawing, trimmed to its inked width and height. */
  finish(): { cols: number; rows: number; lines: string[]; kinds: Uint8Array; owners: string[][] } {
    let cols = 0;
    let rows = 0;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.ch[y]![x] !== " ") {
          cols = Math.max(cols, x + 1);
          rows = y + 1;
        }
      }
    }
    const lines: string[] = [];
    const kinds = new Uint8Array(cols * rows);
    const owners: string[][] = [];
    for (let y = 0; y < rows; y++) {
      lines.push(this.ch[y]!.slice(0, cols).join(""));
      for (let x = 0; x < cols; x++) {
        kinds[y * cols + x] = this.kind[y]![x]!;
        owners.push(this.own[y]![x]!.length ? this.own[y]![x]! : (NO_OWNERS as string[]));
      }
    }
    return { cols, rows, lines, kinds, owners };
  }
}

// ── Source ──────────────────────────────────────────────────

/** The `title:` of a `---` frontmatter block, and the source after it. */
function frontmatter(src: string): { title: string; body: string } {
  const m = /^\s*---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { title: "", body: src };
  const title = /^\s*title:\s*(.+?)\s*$/m.exec(m[1] ?? "");
  return { title: unquote(title?.[1] ?? ""), body: src.slice(m[0].length) };
}

function unquote(s: string): string {
  const t = s.trim();
  return /^(["'`]).*\1$/s.test(t) ? t.slice(1, -1).trim() : t;
}

/** Statement lines: comments, directives and blank lines dropped, `;` separators split. */
function statements(body: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  body.split(/\r?\n/).forEach((raw, i) => {
    const text = raw.replace(/%%.*$/, "");
    for (const part of text.split(/;\s*$|;(?=\s)/)) {
      const t = part.trim();
      if (t) out.push({ text: t, line: i + 1 });
    }
  });
  return out;
}

/** Which diagram a fence holds, or null for one this doesn't draw (pie, gantt, class…). */
export function diagramKind(src: string): "flowchart" | "sequence" | null {
  const first = statements(frontmatter(src).body).find((s) => !s.text.startsWith("%%{"));
  if (!first) return null;
  if (/^(?:flowchart|graph)\b/i.test(first.text)) return "flowchart";
  if (/^sequenceDiagram\b/.test(first.text)) return "sequence";
  return null;
}

/** Labels wrap at word breaks and `<br>`; quotes and markdown-string backticks come off. */
function labelLines(raw: string): string[] {
  const text = unquote(raw)
    .replace(/^`(.*)`$/s, "$1")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/<\/?[a-z][^>]*>/gi, "");
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.trim().split(/\s+/)) {
      if (!word) continue;
      if (line && line.length + 1 + word.length > WRAP) {
        out.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) out.push(line);
  }
  return out.length
    ? out.map((l) => (l.length > WRAP * 2 ? `${l.slice(0, WRAP * 2 - 1)}…` : l))
    : [""];
}

// ── Flowchart ───────────────────────────────────────────────

interface FlowNode {
  id: string;
  lines: string[];
  round: boolean;
  order: number;
}
interface FlowEdge {
  id: string;
  from: string;
  to: string;
  label: string;
  stroke: Stroke;
  head: "arrow" | "circle" | "cross" | "none";
  both: boolean;
}

const OPENERS: readonly [string, string, boolean][] = [
  // [open, close, rounded]
  ["(((", ")))", true],
  ["([", "])", true],
  ["[[", "]]", false],
  ["[(", ")]", true],
  ["((", "))", true],
  ["{{", "}}", true],
  ["[/", "/]", false],
  ["[\\", "\\]", false],
  ["(", ")", true],
  ["[", "]", false],
  ["{", "}", true],
  [">", "]", false],
];

const LINK =
  /^\s*(<)?(-{2,}|={2,}|-\.+-?)(?:\s*([^-=|>.][^|>]*?)\s*(-{2,}|={2,}|\.+-))?(>|o|x)?\s*(?:\|([^|]*)\|)?\s*/;

function parseFlowchart(body: string): { nodes: Map<string, FlowNode>; edges: FlowEdge[] } {
  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  const lines = statements(body);
  for (const { text, line } of lines.slice(1)) {
    if (
      /^(?:subgraph|end|classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/.test(
        text,
      )
    )
      continue;
    let rest = text;
    const node = (): string => {
      const m = /^\s*(\w+)/.exec(rest);
      if (!m) throw new DiagramError(`line ${line}: can't read "${rest.trim()}"`);
      const id = m[1]!;
      rest = rest.slice(m[0].length);
      let entry = nodes.get(id);
      if (!entry) {
        entry = { id, lines: [id], round: false, order: nodes.size };
        nodes.set(id, entry);
      }
      const opener = OPENERS.find(([open]) => rest.startsWith(open));
      if (opener) {
        const [open, close, round] = opener;
        const end =
          open === "[/" || open === "[\\"
            ? Math.max(rest.indexOf("/]"), rest.indexOf("\\]"))
            : rest.indexOf(close, open.length);
        if (end < 0) throw new DiagramError(`line ${line}: missing ${close}`);
        entry.lines = labelLines(rest.slice(open.length, end));
        entry.round = round;
        rest = rest.slice(end + close.length);
      }
      rest = rest.replace(/^:::[\w-]+/, "");
      return id;
    };
    const group = (): string[] => {
      const ids = [node()];
      for (let m = /^\s*&\s*/.exec(rest); m; m = /^\s*&\s*/.exec(rest)) {
        rest = rest.slice(m[0].length);
        ids.push(node());
      }
      return ids;
    };
    let from = group();
    for (let m = LINK.exec(rest); m && m[0].trim(); m = LINK.exec(rest)) {
      rest = rest.slice(m[0].length);
      const to = group();
      const shaft = m[2]!;
      const stroke: Stroke = shaft.startsWith("=")
        ? "thick"
        : shaft.includes(".")
          ? "dotted"
          : "solid";
      const head =
        m[5] === ">" ? "arrow" : m[5] === "o" ? "circle" : m[5] === "x" ? "cross" : "none";
      const label = labelLines(m[6] ?? m[3] ?? "").join(" ");
      for (const a of from)
        for (const b of to)
          edges.push({ id: `e${edges.length}`, from: a, to: b, label, stroke, head, both: !!m[1] });
      from = to;
    }
    if (rest.trim()) throw new DiagramError(`line ${line}: can't read "${rest.trim()}"`);
  }
  if (nodes.size === 0) throw new DiagramError("no steps to draw");
  if (nodes.size > MAX_NODES)
    throw new DiagramError(`${nodes.size} steps is too many to draw here`);
  return { nodes, edges };
}

interface Item {
  id: string;
  node: FlowNode | null;
  edge?: string;
  rank: number;
  w: number;
  h: number;
  x: number;
  cx: number;
  want: number;
}
interface Seg {
  from: string;
  to: string;
  edge: FlowEdge;
  first: boolean;
}

const LAYER_GAP = 4;

function layoutFlowchart(src: string): Diagram {
  const { title, body } = frontmatter(src);
  const { nodes, edges: all } = parseFlowchart(body);
  const ids = [...nodes.keys()];

  // A depth-first walk names the edges that close a loop; the drawing runs top-down without them.
  const back = new Set<string>();
  const state = new Map<string, 1 | 2>();
  const outOf = (n: string): FlowEdge[] => all.filter((e) => e.from === n);
  const visit = (n: string): void => {
    state.set(n, 1);
    for (const e of outOf(n)) {
      const s = state.get(e.to);
      if (s === 1 || e.to === e.from) back.add(e.id);
      else if (!s) visit(e.to);
    }
    state.set(n, 2);
  };
  for (const id of ids) if (!state.has(id)) visit(id);
  const edges = all.filter((e) => !back.has(e.id));

  const rank = new Map(ids.map((id) => [id, 0]));
  for (const id of topoOrder(ids, edges)) {
    for (const e of edges)
      if (e.from === id) rank.set(e.to, Math.max(rank.get(e.to)!, rank.get(id)! + 1));
  }

  const items = new Map<string, Item>();
  const order: string[] = [];
  const box = (n: FlowNode): { w: number; h: number } => ({
    w: Math.max(...n.lines.map((l) => [...l].length)) + 4,
    h: n.lines.length + 2,
  });
  for (const id of ids) {
    const n = nodes.get(id)!;
    items.set(id, { id, node: n, rank: rank.get(id)!, ...box(n), x: 0, cx: 0, want: 0 });
    order.push(id);
  }
  const segs: Seg[] = [];
  for (const e of edges) {
    let prev = e.from;
    for (let r = rank.get(e.from)! + 1; r < rank.get(e.to)!; r++) {
      const d = `${e.id}~${r}`;
      items.set(d, { id: d, node: null, edge: e.id, rank: r, w: 1, h: 0, x: 0, cx: 0, want: 0 });
      order.push(d);
      segs.push({ from: prev, to: d, edge: e, first: prev === e.from });
      prev = d;
    }
    segs.push({ from: prev, to: e.to, edge: e, first: prev === e.from });
  }

  const maxRank = Math.max(...order.map((id) => items.get(id)!.rank));
  const layers: Item[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const id of order) layers[items.get(id)!.rank]!.push(items.get(id)!);
  const preds = new Map<string, Item[]>();
  for (const s of segs) preds.set(s.to, [...(preds.get(s.to) ?? []), items.get(s.from)!]);

  // Each layer sits under the middle of what feeds it, in feed order, nudged apart where boxes would touch.
  layers.forEach((layer, r) => {
    if (r === 0) {
      let x = 0;
      for (const it of layer) {
        it.x = x;
        it.cx = x + Math.floor(it.w / 2);
        x += it.w + LAYER_GAP;
      }
      return;
    }
    layer.forEach((it, i) => {
      const p = preds.get(it.id) ?? [];
      it.want = p.length ? p.reduce((a, q) => a + q.cx, 0) / p.length : i * 8;
    });
    layer.sort((a, b) => a.want - b.want);
    let right = -Infinity;
    for (const it of layer) {
      it.x = Math.max(Math.round(it.want - Math.floor(it.w / 2)), right + LAYER_GAP);
      right = it.x + it.w;
      it.cx = it.x + Math.floor(it.w / 2);
    }
    const shift = Math.round(layer.reduce((a, it) => a + it.want - it.cx, 0) / layer.length);
    for (const it of layer) {
      it.x += shift;
      it.cx += shift;
    }
  });
  const minX = Math.min(...order.map((id) => items.get(id)!.x));
  for (const id of order) {
    const it = items.get(id)!;
    it.x -= minX;
    it.cx -= minX;
  }

  // Rows: each layer is as tall as its tallest box, then one bus row per source that fans
  // sideways, then a row for the drop and its label. A straight drop needs just the one row.
  const layerH = layers.map((layer) => Math.max(3, ...layer.map((it) => it.h)));
  const buses = layers.map((_, r) => {
    const fanning = new Set<string>();
    for (const s of segs) {
      const a = items.get(s.from)!;
      if (a.rank === r && a.cx !== items.get(s.to)!.cx) fanning.add(s.from);
    }
    return [...fanning];
  });
  const labelled = layers.map((_, r) =>
    segs.some((s) => s.first && s.edge.label && items.get(s.from)!.rank === r),
  );
  const gapOf = (r: number): number =>
    buses[r]!.length ? buses[r]!.length + 1 : labelled[r] ? 2 : 1;
  const top = [0];
  for (let r = 0; r < maxRank; r++) top.push(top[r]! + layerH[r]! + gapOf(r));
  const height = top[maxRank]! + layerH[maxRank]!;
  const width = Math.max(...order.map((id) => items.get(id)!.x + items.get(id)!.w)) + WRAP;
  if (height > MAX_ROWS) throw new DiagramError("too tall to draw here");
  const g = new Grid(width, height);
  const hits: Hit[] = [];

  for (const id of order) {
    const it = items.get(id)!;
    const y = top[it.rank]!;
    if (!it.node) {
      g.vline(it.x, y, y + layerH[it.rank]!, it.edge!);
      continue;
    }
    const [tl, tr, bl, br] = it.node.round ? ["╭", "╮", "╰", "╯"] : ["┌", "┐", "└", "┘"];
    g.text(it.x, y, tl + "─".repeat(it.w - 2) + tr, KIND.box, id);
    it.node.lines.forEach((line, i) => {
      g.put(it.x, y + 1 + i, "│", KIND.box, id);
      g.text(it.x + 2, y + 1 + i, line, KIND.text, id);
      g.put(it.x + it.w - 1, y + 1 + i, "│", KIND.box, id);
    });
    g.text(it.x, y + it.h - 1, bl + "─".repeat(it.w - 2) + br, KIND.box, id);
    hits.push({ id, x: it.x, y, w: it.w, h: it.h });
  }

  for (const s of segs) {
    const a = items.get(s.from)!;
    const b = items.get(s.to)!;
    const r = a.rank;
    const o = s.edge.id;
    const bottom = a.node ? top[r]! + a.h - 1 : top[r]! + layerH[r]!;
    const busIndex = buses[r]!.indexOf(s.from);
    const bus = top[r]! + layerH[r]! + Math.max(0, busIndex);
    const entry = top[r + 1]!;
    if (a.node) {
      g.put(
        a.cx,
        bottom,
        s.edge.both && s.first ? "▲" : "┬",
        s.edge.both && s.first ? KIND.arrow : KIND.box,
        a.node.id,
      );
      if (s.edge.both && s.first) g.addOwner(a.cx, bottom, o);
    }
    g.vline(a.cx, bottom, bus, o);
    g.hline(a.cx, b.cx, bus, o);
    g.vline(b.cx, bus, entry, o);
    if (b.node) {
      const head = s.edge.head;
      const mark = head === "arrow" ? "▼" : head === "circle" ? "○" : head === "cross" ? "×" : "┴";
      // The arrowhead sits in the target's top line, so the wire lands on the box.
      g.put(b.cx, entry, mark, head === "none" ? KIND.box : KIND.arrow, o);
    }
    if (s.first && s.edge.label) g.text(b.cx + 2, entry - 1, s.edge.label, KIND.label, o);
  }
  const strokeOf = new Map(edges.map((e) => [e.id, e.stroke]));
  g.settle((owner) => strokeOf.get(owner) ?? "solid");
  const out = g.finish();
  if (out.cols > MAX_COLS) throw new DiagramError("too wide to draw here");

  const near = (id: string): Set<string> =>
    new Set([id, ...edges.filter((e) => e.from === id || e.to === id).map((e) => e.id)]);
  const name = (id: string): string => nodes.get(id)!.lines.join(" ");
  return {
    kind: "flowchart",
    title,
    ...out,
    hits,
    loops: all
      .filter((e) => back.has(e.id))
      .map((e) => `${name(e.from)} → ${name(e.to)}${e.label ? ` (${e.label})` : ""}`),
    count: nodes.size,
    related: near,
  };
}

/** Nodes in an order where every edge points forward (the input has no loops left). */
function topoOrder(ids: readonly string[], edges: readonly FlowEdge[]): string[] {
  const indegree = new Map(ids.map((id) => [id, 0]));
  for (const e of edges) indegree.set(e.to, indegree.get(e.to)! + 1);
  const queue = ids.filter((id) => indegree.get(id) === 0);
  const out: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    out.push(id);
    for (const e of edges) {
      if (e.from !== id) continue;
      indegree.set(e.to, indegree.get(e.to)! - 1);
      if (indegree.get(e.to) === 0) queue.push(e.to);
    }
  }
  return out;
}

// ── Sequence ────────────────────────────────────────────────

interface Message {
  from: number;
  to: number;
  label: string;
  dashed: boolean;
  head: "arrow" | "open" | "cross" | "async";
}

const MESSAGE = /^(.+?)\s*(<<)?(--?)(>>|>|x|\))\s*[+-]?\s*(.+?)\s*:\s*(.*)$/;

function parseSequence(body: string): {
  parts: { id: string; label: string }[];
  msgs: Message[];
  title: string;
} {
  const parts: { id: string; label: string }[] = [];
  const index = new Map<string, number>();
  const part = (id: string, label = id): number => {
    const key = id.trim();
    let i = index.get(key);
    if (i === undefined) {
      i = parts.length;
      index.set(key, i);
      parts.push({ id: key, label: labelLines(label).join(" ") });
    }
    return i;
  };
  const msgs: Message[] = [];
  let title = "";
  for (const { text } of statements(body).slice(1)) {
    const decl = /^(?:create\s+)?(?:participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/.exec(text);
    if (decl) {
      const i = part(decl[1]!, decl[2] ?? decl[1]!);
      if (decl[2]) parts[i]!.label = labelLines(decl[2]).join(" ");
      continue;
    }
    const t = /^title:?\s+(.+)$/.exec(text);
    if (t) {
      title = unquote(t[1]!);
      continue;
    }
    const m = MESSAGE.exec(text);
    if (
      !m ||
      /^(?:note|loop|alt|else|opt|par|and|critical|break|rect|end|activate|deactivate|autonumber|box|destroy|link|links)\b/i.test(
        text,
      )
    )
      continue;
    msgs.push({
      from: part(m[1]!),
      to: part(m[5]!),
      label: labelLines(m[6] ?? "").join(" "),
      dashed: m[3] === "--",
      head: m[4] === ">>" ? "arrow" : m[4] === ">" ? "open" : m[4] === "x" ? "cross" : "async",
    });
  }
  if (msgs.length === 0) throw new DiagramError("no messages to draw");
  return { parts, msgs, title };
}

function layoutSequence(src: string): Diagram {
  const fm = frontmatter(src);
  const { parts, msgs, title } = parseSequence(fm.body);
  const n = parts.length;
  const w = parts.map((p) => [...p.label].length + 4);
  const gaps = Array.from(
    { length: Math.max(0, n - 1) },
    (_, i) => Math.ceil(w[i]! / 2) + Math.ceil(w[i + 1]! / 2) + 2,
  );
  let rightPad = Math.ceil(w[n - 1]! / 2);
  for (const m of msgs) {
    const need = [...m.label].length + 4;
    if (m.from === m.to) {
      if (m.from < n - 1) gaps[m.from] = Math.max(gaps[m.from]!, need + 2);
      else rightPad = Math.max(rightPad, need + 2);
      continue;
    }
    const lo = Math.min(m.from, m.to);
    const hi = Math.max(m.from, m.to);
    const span = gaps.slice(lo, hi).reduce((a, b) => a + b, 0);
    if (span < need) gaps[hi - 1]! += need - span;
  }
  const cx = [Math.ceil(w[0]! / 2)];
  gaps.forEach((gap, i) => cx.push(cx[i]! + gap));
  const height = 4 + msgs.length * 3;
  const width = cx[n - 1]! + rightPad + 2;
  if (height > MAX_ROWS) throw new DiagramError("too tall to draw here");
  if (width > MAX_COLS) throw new DiagramError("too wide to draw here");
  const g = new Grid(width, height);
  const hits: Hit[] = [];

  parts.forEach((p, i) => {
    const o = `p${i}`;
    const x = cx[i]! - Math.floor(w[i]! / 2);
    g.text(x, 0, "┌" + "─".repeat(w[i]! - 2) + "┐", KIND.box, o);
    g.put(x, 1, "│", KIND.box, o);
    g.text(x + 2, 1, p.label, KIND.text, o);
    g.put(x + w[i]! - 1, 1, "│", KIND.box, o);
    g.text(x, 2, "└" + "─".repeat(w[i]! - 2) + "┘", KIND.box, o);
    g.put(cx[i]!, 2, "┬", KIND.box, o);
    for (let y = 3; y < height; y++) g.put(cx[i]!, y, "│", KIND.wire, o);
    hits.push({ id: o, x, y: 0, w: w[i]!, h: 3 });
  });

  msgs.forEach((m, i) => {
    const o = `m${i}`;
    const y = 4 + i * 3;
    const a = cx[m.from]!;
    const b = cx[m.to]!;
    const dash = m.dashed ? "┄" : "─";
    const headRight =
      m.head === "arrow" ? "▶" : m.head === "cross" ? "×" : m.head === "async" ? "▷" : dash;
    const headLeft =
      m.head === "arrow" ? "◀" : m.head === "cross" ? "×" : m.head === "async" ? "◁" : dash;
    if (m.from === m.to) {
      g.text(a + 2, y, m.label, KIND.text, o);
      g.put(a, y + 1, "├", KIND.wire, o);
      for (let x = a + 1; x < a + 4; x++) g.put(x, y + 1, dash, KIND.wire, o);
      g.put(a + 4, y + 1, "┐", KIND.wire, o);
      g.put(a + 1, y + 2, headLeft, KIND.arrow, o);
      for (let x = a + 2; x < a + 4; x++) g.put(x, y + 2, dash, KIND.wire, o);
      g.put(a + 4, y + 2, "┘", KIND.wire, o);
      hits.push({ id: o, x: a + 1, y, w: Math.max([...m.label].length + 2, 5), h: 3 });
      return;
    }
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    g.text(lo + 2, y, m.label, KIND.text, o);
    for (let x = lo + 1; x < hi; x++) {
      const crossed = cx.indexOf(x);
      if (crossed >= 0) {
        // Crossing another lifeline keeps it whole.
        g.put(x, y + 1, "┼", KIND.wire, o);
        g.addOwner(x, y + 1, `p${crossed}`);
      } else g.put(x, y + 1, dash, KIND.wire, o);
    }
    g.put(a, y + 1, b > a ? "├" : "┤", KIND.wire, `p${m.from}`);
    g.addOwner(a, y + 1, o);
    if (b > a) g.put(b - 1, y + 1, headRight, KIND.arrow, o);
    else g.put(b + 1, y + 1, headLeft, KIND.arrow, o);
    hits.push({ id: o, x: lo + 1, y, w: hi - lo - 1, h: 2 });
  });

  const out = g.finish();
  const involves = (p: number): string[] =>
    msgs.flatMap((m, k) => (m.from === p || m.to === p ? [`m${k}`] : []));
  return {
    kind: "sequence",
    title: fm.title || title,
    ...out,
    hits,
    loops: [],
    count: msgs.length,
    related: (id) => {
      const k = Number(id.slice(1));
      if (id.startsWith("p")) return new Set([id, ...involves(k)]);
      const m = msgs[k]!;
      return new Set([id, `p${m.from}`, `p${m.to}`]);
    },
  };
}

// ── Entry ───────────────────────────────────────────────────

export type Layout = { ok: true; diagram: Diagram } | { ok: false; error: string } | null;

/** Recent layouts by source: a chat opened again doesn't lay its diagrams out twice. */
const CACHE_MAX = 64;
const cache = new Map<string, Layout>();

/**
 * Lay out a mermaid fence's source. Null when it isn't a kind this draws (it stays a code
 * block); an error when it is one but can't be read.
 */
export function layoutMermaid(src: string): Layout {
  const hit = cache.get(src);
  if (hit !== undefined) {
    cache.delete(src);
    cache.set(src, hit);
    return hit;
  }
  const kind = diagramKind(src);
  let result: Layout = null;
  if (kind) {
    try {
      result = {
        ok: true,
        diagram: kind === "flowchart" ? layoutFlowchart(src) : layoutSequence(src),
      };
    } catch (err) {
      if (!(err instanceof DiagramError)) throw err;
      result = { ok: false, error: err.message };
    }
  }
  cache.set(src, result);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return result;
}

// ── Painting ────────────────────────────────────────────────

export interface Run {
  readonly text: string;
  readonly kind: number;
  readonly owners: readonly string[];
}

/** Each row as runs of one ink and one set of owners, so a highlight flips a few spans, not every cell. */
export function diagramRuns(d: Diagram): Run[][] {
  const rows: Run[][] = [];
  for (let y = 0; y < d.rows; y++) {
    const runs: Run[] = [];
    const line = d.lines[y]!;
    let start = 0;
    const key = (x: number): string => {
      const k = d.kinds[y * d.cols + x]!;
      return k === KIND.none ? "" : `${k}|${d.owners[y * d.cols + x]!.join(" ")}`;
    };
    for (let x = 1; x <= d.cols; x++) {
      if (x < d.cols && key(x) === key(start)) continue;
      const i = y * d.cols + start;
      runs.push({ text: line.slice(start, x), kind: d.kinds[i]!, owners: d.owners[i]! });
      start = x;
    }
    rows.push(runs);
  }
  return rows;
}

/** Paint classes by level: 0 blank, 1–5 the inks of `KIND`, 6 warm, 7 hot. */
export const DRAW_CLASSES: readonly string[] = [
  "",
  "mm-w",
  "mm-a",
  "mm-b",
  "mm-t",
  "mm-l",
  "ah-warm",
  "ah-hot",
];
const DUST = "░░░▒▒▓";
const SWEEP_DOWN_MS = 440;
const SWEEP_ACROSS_MS = 140;
const SCATTER_MS = 80;
const HOT_MS = 220;
const WARM_MS = 520;
const DUST_STEP_MS = 90;

function hash(a: number, b: number, c = 0): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** How long the draw-in takes. */
export function drawInDuration(): number {
  return SWEEP_DOWN_MS + SWEEP_ACROSS_MS + SCATTER_MS + WARM_MS;
}

/**
 * One frame of the draw-in, `t` ms after it starts: every inked cell is dust until its turn
 * (a sweep from the top, a little across), then lands in heat and cools to its own ink.
 */
export function drawInFrame(d: Diagram, t: number): { text: string; levels: Uint8Array } {
  const step = Math.floor(t / DUST_STEP_MS);
  let text = "";
  const levels = new Uint8Array(d.rows * (d.cols + 1));
  let i = 0;
  for (let y = 0; y < d.rows; y++) {
    const line = d.lines[y]!;
    for (let x = 0; x < d.cols; x++, i++) {
      const c = line[x]!;
      const kind = d.kinds[y * d.cols + x]!;
      if (kind === KIND.none) {
        text += c;
        continue;
      }
      const at =
        (y / d.rows) * SWEEP_DOWN_MS +
        (x / Math.max(1, d.cols)) * SWEEP_ACROSS_MS +
        hash(x, y) * SCATTER_MS;
      if (t < at) {
        text += DUST[Math.floor(hash(x, y, step) * DUST.length)]!;
        levels[i] = 7;
      } else {
        text += c;
        const age = t - at;
        levels[i] = age < HOT_MS ? 7 : age < WARM_MS ? 6 : kind;
      }
    }
    text += "\n";
    i++;
  }
  return { text, levels };
}

// ── Fences ──────────────────────────────────────────────────

/**
 * Whether a marked block's raw text is a complete fence (its closing ``` has arrived), as opposed
 * to one still streaming: marked closes an open fence at the end of the text on its own.
 */
export function isFenceClosed(raw: string): boolean {
  const t = raw.trim();
  const open = /^(`{3,}|~{3,})/.exec(t);
  if (!open) return false;
  const newline = t.indexOf("\n");
  if (newline === -1) return false;
  const body = t.slice(newline + 1).trimEnd();
  const fence = open[1]![0]!;
  return new RegExp(`(^|\\n)[ \\t]*\\${fence}{${open[1]!.length},}$`).test(body);
}
