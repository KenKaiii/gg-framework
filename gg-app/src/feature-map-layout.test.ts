import { describe, expect, it } from "vitest";
import type { FeatureMapFeature } from "./agent";
import {
  boxText,
  clampPan,
  COLS,
  layoutMap,
  litCells,
  MARK,
  NODE_W,
  wireRows,
} from "./feature-map-layout";

const f = (
  id: string,
  area: string,
  role: FeatureMapFeature["role"] = "feature",
): FeatureMapFeature => ({
  id,
  name: id,
  area,
  say: "",
  role,
  files: 1,
  lines: 1,
  maxBranches: 0,
  tested: 0,
  testable: 0,
  oldestChange: null,
  paths: [],
  links: [],
  actions: [],
  explain: "",
});

describe("layoutMap", () => {
  const features = [
    f("a", "Work"),
    f("b", "Work"),
    f("c", "Helpers"),
    f("d", "Extras"),
    f("hub:x", "", "hub"),
    f("hub:y", "", "hub"),
    f("uncharted", "", "uncharted"),
  ];
  const layout = layoutMap(features);

  it("places every box once, areas in two columns and shared files in the middle", () => {
    expect(layout.nodes.map((n) => n.id).sort()).toEqual(features.map((x) => x.id).sort());
    expect(layout.nodes.filter((n) => n.side === "center").map((n) => n.id)).toEqual([
      "hub:x",
      "hub:y",
    ]);
    expect(new Set(layout.nodes.filter((n) => n.side !== "center").map((n) => n.side))).toEqual(
      new Set(["left", "right"]),
    );
    expect(layout.labels.map((l) => l.text)).toContain("NOT ON THE MAP");
    expect(layout.arrows).toHaveLength(1);
  });

  it("draws joined wires on a fixed-width grid", () => {
    const rows = wireRows(layout, new Set());
    expect(rows).toHaveLength(layout.rows);
    for (const r of rows) expect(r.map((x) => x.text).join("")).toHaveLength(COLS);
    const text = rows.map((r) => r.map((x) => x.text).join("")).join("\n");
    expect(text).toMatch(/[├┤┼┬┴]/);
    expect(text).toContain("── WORK ");
  });

  it("lights the selected box's wire and its links'", () => {
    const lit = litCells(layout, ["a", "c"]);
    expect(lit.size).toBeGreaterThan(10);
    const rows = wireRows(layout, lit);
    expect(rows.some((r) => r.some((run) => run.lit))).toBe(true);
    expect(litCells(layout, ["hub:x"]).size).toBe(0);
  });

  it("works without shared files", () => {
    const l = layoutMap([f("a", "Work"), f("b", "Other")]);
    expect(l.nodes).toHaveLength(2);
    expect(wireRows(l, new Set()).length).toBe(l.rows);
  });
});

describe("boxText", () => {
  it("frames the title and lines at a fixed width, heavy when it needs a look", () => {
    const box = boxText(
      "A very long feature name that runs on",
      [`${MARK} 2 to fix: too big`, "300 lines"],
      NODE_W,
      { right: true, heavy: true },
    );
    const lines = box.split("\n");
    expect(lines).toHaveLength(4);
    for (const l of lines) expect(l).toHaveLength(NODE_W);
    expect(lines[0]).toMatch(/^┏━ A very long feature name th… ━┓$/);
    expect(lines[1]?.endsWith("┣")).toBe(true);
    expect(boxText("Hub", ["x"], 30, { down: true }).split("\n").pop()).toContain("┬");
  });

  it("stops the map's edges at the stage's middle", () => {
    const stage = { w: 400, h: 300 };
    expect(clampPan({ x: 5000, y: -5000, z: 1 }, stage, 1000, 600)).toEqual({
      x: 200,
      y: -450,
      z: 1,
    });
    expect(clampPan({ x: -5000, y: 5000, z: 0.5 }, stage, 1000, 600)).toEqual({
      x: -300,
      y: 150,
      z: 0.5,
    });
    expect(clampPan({ x: 10, y: 20, z: 1 }, stage, 1000, 600)).toEqual({ x: 10, y: 20, z: 1 });
  });
});
