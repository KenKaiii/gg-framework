import { describe, expect, it } from "vitest";
import {
  KIND,
  diagramKind,
  diagramRuns,
  drawInDuration,
  drawInFrame,
  isFenceClosed,
  layoutMermaid,
  type Diagram,
} from "./mermaid-ascii";

const FLOW = `---
title: How a send reaches the model
---
flowchart TD
  A[You press Send] --> B[agent.ts sends the prompt]
  B --> C{Sidecar ready?}
  C -->|no| D[Wait for waitForReady]
  D --> E
  C -->|yes| E[Rust command attaches the session]
  E --> F[Provider streams the reply]`;

const SEQ = `sequenceDiagram
  participant App as gg-app
  participant Rust as Tauri
  participant Car as Sidecar
  App->>Rust: invoke the command
  Rust->>Car: HTTP request
  Car-->>App: text deltas
  App->>App: words land`;

function draw(src: string): Diagram {
  const layout = layoutMermaid(src);
  if (!layout?.ok) throw new Error(`expected a drawing, got ${JSON.stringify(layout)}`);
  return layout.diagram;
}
const text = (d: Diagram): string => d.lines.join("\n");

describe("flowchart", () => {
  it("draws every step in a box, its title and the branch labels", () => {
    const d = draw(FLOW);
    expect(d.kind).toBe("flowchart");
    expect(d.title).toBe("How a send reaches the model");
    expect(d.count).toBe(6);
    for (const label of ["You press Send", "Sidecar ready?", "Rust command attaches the session"])
      expect(text(d)).toContain(`│ ${label} │`);
    expect(text(d)).toContain("no");
    expect(text(d)).toContain("yes");
    // A choice gets rounded corners; a plain step square ones.
    expect(text(d)).toContain("╭");
    expect(text(d)).toContain("┌");
  });

  it("keeps every row the drawing's full width, with a kind and owners per cell", () => {
    const d = draw(FLOW);
    for (const line of d.lines) expect(line.length).toBe(d.cols);
    expect(d.kinds.length).toBe(d.cols * d.rows);
    expect(d.owners.length).toBe(d.cols * d.rows);
  });

  it("lands each arrow in its target's top line", () => {
    const d = draw("flowchart TD\n  A --> B");
    expect(d.lines).toEqual(["┌───┐", "│ A │", "└─┬─┘", "  │  ", "┌─▼─┐", "│ B │", "└───┘"]);
  });

  it("lights a step with the wires that touch it", () => {
    const d = draw(FLOW);
    const related = d.related("C");
    expect(related.has("C")).toBe(true);
    expect([...related].filter((id) => id.startsWith("e"))).toHaveLength(3);
  });

  it("reads chains, & groups, edge text and the other shapes", () => {
    const d = draw(`graph LR
      A(Start) --> B([Load]) --> C[[Check]]
      A & B -- maybe --> D((End))
      %% a comment
      classDef hot fill:#f00
      C -.-> D
      C ==> E{{Hex}}`);
    expect(d.count).toBe(5);
    for (const label of ["Start", "Load", "Check", "End", "Hex", "maybe"])
      expect(text(d)).toContain(label);
    expect(text(d)).toMatch(/[┆┄]/);
    expect(text(d)).toMatch(/[┃━]/);
  });

  it("wraps long labels inside their box", () => {
    const d = draw("flowchart TD\n  A[One label that is far too long to sit on a single line]");
    expect(d.rows).toBe(4);
    expect(Math.max(...d.lines.map((l) => l.length))).toBeLessThanOrEqual(40);
  });

  it("reads loops out under the drawing instead of routing them", () => {
    const d = draw("flowchart TD\n  A[Try] --> B[Check]\n  B -->|retry| A\n  B --> C[Done]");
    expect(d.loops).toEqual(["Check → Try (retry)"]);
    expect(d.count).toBe(3);
  });

  it("names what it can't read", () => {
    expect(layoutMermaid("flowchart TD\n  A[Open --> B")).toEqual({
      ok: false,
      error: "line 2: missing ]",
    });
    expect(layoutMermaid("flowchart TD\n  A --> ???")).toMatchObject({ ok: false });
  });

  it("declines a diagram too big to read as a drawing", () => {
    const many = Array.from({ length: 90 }, (_, i) => `  N${i} --> N${i + 1}`).join("\n");
    expect(layoutMermaid(`flowchart TD\n${many}`)).toMatchObject({ ok: false });
  });
});

describe("sequence", () => {
  it("draws participants, messages, crossings and a self-message", () => {
    const d = draw(SEQ);
    expect(d.kind).toBe("sequence");
    expect(d.count).toBe(4);
    for (const label of [
      "gg-app",
      "Tauri",
      "Sidecar",
      "invoke the command",
      "text deltas",
      "words land",
    ])
      expect(text(d)).toContain(label);
    expect(text(d)).toContain("▶");
    expect(text(d)).toContain("◀");
    // The reply back to gg-app crosses Tauri's lifeline without cutting it.
    expect(text(d)).toContain("┼");
    expect(text(d)).toContain("┄");
  });

  it("lights a message with both ends, and a participant with its messages", () => {
    const d = draw(SEQ);
    expect([...d.related("m1")].sort()).toEqual(["m1", "p1", "p2"]);
    expect([...d.related("p1")].sort()).toEqual(["m0", "m1", "p1"]);
  });

  it("skips notes and blocks it doesn't draw", () => {
    const d = draw("sequenceDiagram\n  Note over A: hi\n  loop every second\n  A->>B: ping\n  end");
    expect(d.count).toBe(1);
  });
});

describe("kinds and fences", () => {
  it("leaves other diagram kinds as code", () => {
    expect(diagramKind('pie\n  "a": 1')).toBeNull();
    expect(layoutMermaid("gantt\n  title x")).toBeNull();
    expect(diagramKind("%%{init: {}}%%\nflowchart TD\n  A")).toBe("flowchart");
  });

  it("tells a closed fence from one still streaming", () => {
    expect(isFenceClosed("```mermaid\nflowchart TD\n  A --> B\n```")).toBe(true);
    expect(isFenceClosed("```mermaid\nflowchart TD\n  A --> B")).toBe(false);
    expect(isFenceClosed("```mermaid")).toBe(false);
    expect(isFenceClosed("~~~mermaid\nA\n~~~")).toBe(true);
  });
});

describe("painting", () => {
  it("splits rows into runs that rebuild the drawing", () => {
    const d = draw(FLOW);
    const runs = diagramRuns(d);
    expect(runs.map((row) => row.map((r) => r.text).join(""))).toEqual(d.lines);
    // Runs merge cells, so a highlight flips far fewer spans than there are cells.
    const spans = runs.flat().filter((r) => r.kind !== KIND.none).length;
    expect(spans).toBeLessThan((d.cols * d.rows) / 4);
  });

  it("draws in from dust and settles on the drawing", () => {
    const d = draw(FLOW);
    const start = drawInFrame(d, 0);
    expect(start.text).not.toContain("│ You press Send │");
    expect(start.levels).toContain(7);
    const end = drawInFrame(d, drawInDuration());
    expect(end.text).toBe(d.lines.join("\n") + "\n");
    expect([...end.levels].some((l) => l >= 6)).toBe(false);
    expect(end.levels.length).toBe(end.text.length);
  });
});
