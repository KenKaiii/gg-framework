import { describe, expect, it } from "vitest";
import { projectBar, readBar } from "./read-bar";

const text = (runs: ReturnType<typeof readBar>): string => runs.map((r) => r.text).join("");

describe("read bar", () => {
  it("always spans its width, filling in eighth blocks with a wake off the edge", () => {
    for (const p of [0, 0.13, 0.5, 0.99, 1])
      for (const t of [0, 0.4, 1.7]) expect([...text(readBar(p, 36, t, true))]).toHaveLength(36);
    const half = readBar(0.5, 36, 0, false);
    expect(half[0]).toEqual({ kind: "fill", text: "█".repeat(18) });
    expect(half[1]?.kind).toBe("head");
    expect(text(readBar(1, 36, 0, true))).toBe("█".repeat(36));
    expect(readBar(0.51, 36, 0, false)[0]?.text.endsWith("▍")).toBe(true);
  });

  it("combs what's left with a glint only while moving", () => {
    const frames = [0.3, 0.9, 1.5, 2.1].map((t) => text(readBar(0.25, 36, t, true)));
    expect(new Set(frames).size).toBeGreaterThan(1);
    expect(readBar(0.25, 36, 1, false).some((r) => r.kind === "glint")).toBe(false);
  });

  it("gives each project a solid bar once read, and a sweep while reading", () => {
    expect(text(projectBar(true, 12, 3, 0, true))).toBe("█".repeat(12));
    const sweep = [0, 0.4, 0.8].map((t) => text(projectBar(false, 12, t, 0, true)));
    expect(new Set(sweep).size).toBe(3);
    for (const s of sweep) expect([...s]).toHaveLength(12);
    expect(text(projectBar(false, 12, 1, 0, false))).toBe("░".repeat(12));
  });
});
