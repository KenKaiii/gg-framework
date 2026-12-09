// The Feature map on a character grid: features in two columns by area, shared files down the
// middle, and wires that are direction bits per cell, so crossings and joints draw themselves.
import type { FeatureMapFeature } from "./agent";

export const NODE_W = 34;
export const NODE_H = 4;
const STEP = 5;
const LBUS = 40;
export const HUB_X = 44;
export const HUB_W = 30;
const RBUS = 77;
export const RIGHT_X = 84;
export const COLS = 118;
/** Holds the status column's place in a box's first line; the panel draws the mark there. */
export const MARK = "\u0001\u0002";

export type Side = "left" | "right" | "center";

export interface LayoutNode {
  readonly id: string;
  readonly side: Side;
  readonly x: number;
  readonly y: number;
  /** The row its wire leaves from. */
  readonly row: number;
  /** Order it lands in when the map first shows. */
  readonly index: number;
}

export interface MapLayout {
  readonly rows: number;
  readonly nodes: readonly LayoutNode[];
  readonly labels: readonly {
    readonly side: "left" | "right";
    readonly y: number;
    readonly text: string;
  }[];
  readonly bits: readonly Uint8Array[];
  readonly owner: readonly (readonly (string | null)[])[];
  /** Where the side buses meet the middle. */
  readonly join: number;
  /** Rows with a ▼ between two shared files. */
  readonly arrows: readonly number[];
}

const U = 1;
const R = 2;
const D = 4;
const L = 8;
const JOINT: Readonly<Record<number, string>> = {
  5: "│",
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
  1: "╵",
  4: "╷",
  2: "╶",
  8: "╴",
};

/** Areas in the order they first appear, split into two columns of about equal height. */
function columns(
  features: readonly FeatureMapFeature[],
): Record<"left" | "right", [string, FeatureMapFeature[]][]> {
  const areas = new Map<string, FeatureMapFeature[]>();
  for (const f of features) {
    if (f.role === "hub") continue;
    const area = f.role === "uncharted" ? "Not on the map" : f.area || "Features";
    areas.set(area, [...(areas.get(area) ?? []), f]);
  }
  const out: Record<"left" | "right", [string, FeatureMapFeature[]][]> = { left: [], right: [] };
  const height = { left: 0, right: 0 };
  const weight = (fs: readonly FeatureMapFeature[]): number => 2 + fs.length * STEP;
  const total = [...areas.values()].reduce((n, fs) => n + weight(fs), 0);
  // Fill the left column to about half, keeping areas whole and in order.
  for (const [area, fs] of areas) {
    const side =
      height.left + weight(fs) / 2 <= total / 2 || out.left.length === 0 ? "left" : "right";
    out[side].push([area, fs]);
    height[side] += weight(fs);
  }
  return out;
}

export function layoutMap(features: readonly FeatureMapFeature[]): MapLayout {
  const nodes: LayoutNode[] = [];
  const labels: MapLayout["labels"][number][] = [];
  const cols = columns(features);
  let index = 0;
  for (const side of ["left", "right"] as const) {
    let y = 0;
    cols[side].forEach(([area, fs], i) => {
      if (i) y += 1;
      labels.push({ side, y, text: area.toUpperCase() });
      y += 1;
      for (const f of fs) {
        nodes.push({
          id: f.id,
          side,
          x: side === "left" ? 0 : RIGHT_X,
          y,
          row: y + 1,
          index: index++,
        });
        y += STEP;
      }
    });
  }
  const hubs = features.filter((f) => f.role === "hub");
  const sideRows = Math.max(NODE_H, ...nodes.map((d) => d.y + NODE_H));
  const spine = hubs.length ? hubs.length * NODE_H + (hubs.length - 1) * 2 : 1;
  const rows = Math.max(sideRows, spine) + 1;
  const top = Math.max(0, Math.round((rows - spine) / 2));
  hubs.forEach((h, i) =>
    nodes.push({
      id: h.id,
      side: "center",
      x: HUB_X,
      y: top + i * (NODE_H + 2),
      row: top + i * (NODE_H + 2) + 1,
      index: index++,
    }),
  );
  const hubNodes = nodes.filter((d) => d.side === "center");
  // Every feature calls in through the middle shared file.
  const join = hubNodes.length
    ? (hubNodes[Math.floor((hubNodes.length - 1) / 2)]?.row ?? top)
    : top;

  const bits = Array.from({ length: rows }, () => new Uint8Array(COLS));
  const owner = Array.from({ length: rows }, () => new Array<string | null>(COLS).fill(null));
  const set = (y: number, x: number, b: number, id: string): void => {
    const row = bits[y];
    if (!row || x < 0 || x >= COLS) return;
    row[x] = (row[x] ?? 0) | b;
    const o = owner[y];
    if (o && o[x] === null) o[x] = id;
  };
  const h = (y: number, x0: number, x1: number, id: string): void => {
    const [a, b] = [Math.min(x0, x1), Math.max(x0, x1)];
    for (let x = a; x <= b; x++) set(y, x, (x > a ? L : 0) | (x < b ? R : 0), id);
  };
  const v = (x: number, y0: number, y1: number, id: string): void => {
    const [a, b] = [Math.min(y0, y1), Math.max(y0, y1)];
    for (let y = a; y <= b; y++) set(y, x, (y > a ? U : 0) | (y < b ? D : 0), id);
  };
  for (const side of ["left", "right"] as const) {
    const mine = nodes.filter((d) => d.side === side);
    if (!mine.length) continue;
    const bus = side === "left" ? LBUS : RBUS;
    for (const d of mine) {
      h(d.row, side === "left" ? NODE_W : bus, side === "left" ? bus : RIGHT_X - 1, d.id);
      // The wire runs on into the box's border joint.
      set(d.row, side === "left" ? NODE_W : RIGHT_X - 1, side === "left" ? L : R, d.id);
    }
    const ends = mine.map((d) => d.row).concat(join);
    v(bus, Math.min(...ends), Math.max(...ends), `bus:${side}`);
    if (hubNodes.length) {
      h(
        join,
        side === "left" ? LBUS : HUB_X + HUB_W,
        side === "left" ? HUB_X - 1 : RBUS,
        `bus:${side}`,
      );
      set(
        join,
        side === "left" ? HUB_X - 1 : HUB_X + HUB_W,
        side === "left" ? R : L,
        `bus:${side}`,
      );
    } else {
      h(
        join,
        side === "left" ? LBUS : HUB_X + Math.floor(HUB_W / 2),
        side === "left" ? HUB_X + Math.floor(HUB_W / 2) : RBUS,
        `bus:${side}`,
      );
    }
  }
  const cx = HUB_X + Math.floor(HUB_W / 2);
  const arrows: number[] = [];
  hubNodes.slice(0, -1).forEach((s, i) => {
    v(cx, s.y + NODE_H, s.y + NODE_H + 1, `spine:${i}`);
    set(s.y + NODE_H, cx, U, `spine:${i}`);
    arrows.push(s.y + NODE_H + 1);
  });
  return { rows, nodes, labels, bits, owner, join, arrows };
}

/** The wire cells lit for a selected feature: its own wire and its links', along the buses between. */
export function litCells(layout: MapLayout, ids: readonly string[]): Set<string> {
  const lit = new Set<string>();
  const ends = layout.nodes.filter((d) => ids.includes(d.id) && d.side !== "center");
  if (!ends.length) return lit;
  const sides = new Set(ends.map((d) => d.side));
  layout.owner.forEach((row, y) =>
    row.forEach((o, x) => {
      if (!o) return;
      if (ids.includes(o)) lit.add(`${x},${y}`);
      const side = o.startsWith("bus:") ? (o.slice(4) as Side) : null;
      if (side && sides.has(side)) {
        const mine = ends.filter((d) => d.side === side).map((d) => d.row);
        const span = sides.size > 1 ? mine.concat(layout.join) : mine;
        if (y >= Math.min(...span) && y <= Math.max(...span) && x !== undefined)
          lit.add(`${x},${y}`);
      }
    }),
  );
  return lit;
}

/** The wire grid as rows of runs, each lit or not. */
export function wireRows(
  layout: MapLayout,
  lit: ReadonlySet<string>,
): { text: string; lit: boolean }[][] {
  const label = new Map(
    layout.labels.map((l) => [`${l.side},${l.y}`, `── ${l.text} `.padEnd(NODE_W, "─")]),
  );
  const cx = HUB_X + Math.floor(HUB_W / 2);
  return layout.bits.map((row, y) => {
    const runs: { text: string; lit: boolean }[] = [];
    for (let x = 0; x < COLS; x++) {
      let ch = JOINT[row[x] ?? 0] ?? " ";
      const left = label.get(`left,${y}`);
      const right = label.get(`right,${y}`);
      if (left && x < NODE_W) ch = left[x] ?? ch;
      if (right && x >= RIGHT_X && x < RIGHT_X + NODE_W) ch = right[x - RIGHT_X] ?? ch;
      if (x === cx && layout.arrows.includes(y)) ch = "▼";
      const on = lit.has(`${x},${y}`);
      const last = runs[runs.length - 1];
      if (last && last.lit === on) last.text += ch;
      else runs.push({ text: ch, lit: on });
    }
    return runs;
  });
}

const BOX = { light: "┌─┐│└┘├┤┬", heavy: "┏━┓┃┗┛┣┫┳" } as const;

/** One box: title in the top rule, then its lines, with joints where wires meet it. */
export function boxText(
  title: string,
  lines: readonly string[],
  width: number,
  opts: { left?: boolean; right?: boolean; down?: boolean; heavy?: boolean } = {},
): string {
  const [tl, hz, tr, vt, bl, br, jr, jl, jd] = [
    ...(opts.heavy ? BOX.heavy : BOX.light),
  ] as string[];
  const room = width - 6;
  const name = title.length > room ? `${title.slice(0, room - 1)}…` : title;
  const t = ` ${name} `;
  const top = `${tl}${hz}${t}${(hz ?? "─").repeat(Math.max(1, width - 3 - t.length))}${tr}`;
  const body = lines.map((l, i) => {
    const inner = width - 4;
    const fit = l.length > inner ? `${l.slice(0, inner - 1)}…` : l.padEnd(inner);
    return `${i === 0 && opts.left ? jl : vt} ${fit} ${i === 0 && opts.right ? jr : vt}`;
  });
  const mid = Math.floor(width / 2);
  const bottom = `${bl}${(hz ?? "─").repeat(width - 2)}${br}`;
  return [
    top.slice(0, width),
    ...body,
    opts.down ? bottom.slice(0, mid) + jd + bottom.slice(mid + 1) : bottom,
  ].join("\n");
}

/**
 * Where the map may sit in its stage: each edge stops at the stage's middle, so part of the map
 * always shows and it can't be dragged away for good. `w`/`h` are the map's unscaled size.
 */
export function clampPan(
  view: { x: number; y: number; z: number },
  stage: { w: number; h: number },
  w: number,
  h: number,
): { x: number; y: number; z: number } {
  const clamp = (v: number, size: number, room: number): number =>
    Math.min(room / 2, Math.max(room / 2 - size, v));
  return {
    z: view.z,
    x: clamp(view.x, w * view.z, stage.w),
    y: clamp(view.y, h * view.z, stage.h),
  };
}
