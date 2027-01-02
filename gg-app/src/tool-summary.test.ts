import { describe, expect, it } from "vitest";
import {
  summarizeTools,
  toolKind,
  toolTarget,
  toolVerb,
  workedFor,
  type ToolSummaryRow,
} from "./tool-summary";

const row = (
  name: string,
  args: Record<string, unknown> = {},
  isError = false,
): ToolSummaryRow => ({ name, args, status: "done", isError });

describe("tool wording", () => {
  it("maps names to kinds and verbs, with a fallback", () => {
    expect(toolKind("bash")).toBe("command");
    expect(toolVerb("bash")).toBe("Ran");
    expect(toolVerb("edit")).toBe("Edited");
    expect(toolVerb("ls")).toBe("Listed");
    expect(toolVerb("web_fetch")).toBe("Searched the web");
    expect(toolVerb("tasks")).toBe("Updated the plan");
    expect(toolVerb("browser")).toBe("Used browser");
  });

  it("picks the target each tool worked on", () => {
    expect(toolTarget("bash", { command: "pnpm test\necho done" })).toBe("pnpm test");
    expect(toolTarget("read", { file_path: "src/a.ts" })).toBe("src/a.ts");
    expect(toolTarget("edit", { files: [{ file_path: "a" }, { file_path: "b" }] })).toBe("2 files");
    expect(toolTarget("grep", { pattern: "foo" })).toBe("foo");
    expect(toolTarget("web_fetch", { url: "https://x.dev" })).toBe("https://x.dev");
    expect(toolTarget("tasks", { action: "list" })).toBeNull();
    expect(toolTarget("browser", { url: "http://localhost" })).toBe("http://localhost");
  });
});

describe("summaries", () => {
  it("separates time waiting for answers and ignores impossible wait durations", () => {
    expect(workedFor(2_400_000, [], 1_800_000)).toBe("Worked for 10m · waited 30m for answers");
    for (const wait of [-1000, NaN, Infinity, 2000])
      expect(workedFor(1000, [], wait)).toBe("Worked for 1s");
  });
  it("sums a block in first-seen order, counting distinct files", () => {
    expect(
      summarizeTools([
        row("bash", { command: "ls" }),
        row("read", { file_path: "a" }),
        row("read", { file_path: "b" }),
        row("read", { file_path: "a" }),
      ]),
    ).toBe("Ran 1 command · read 2 files");
  });

  it("adds failures at the end", () => {
    expect(
      summarizeTools([row("bash", { command: "x" }, true), row("bash", { command: "y" })]),
    ).toBe("Ran 2 commands · 1 failed");
  });

  it("words the folded last block with the turn's time", () => {
    expect(
      workedFor(12_000, [row("bash", { command: "a" }), row("edit", { file_path: "w.ts" })]),
    ).toBe("Worked for 12s · ran 1 command · edited 1 file");
  });
});
