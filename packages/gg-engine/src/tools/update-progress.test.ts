import { expect, it, vi } from "vitest";
import { createUpdateProgressTool } from "./update-progress.js";

it("reports a short activity without requiring a made-up result or next step", async () => {
  const report = vi.fn();
  const tool = createUpdateProgressTool(report);
  for (const now of ["  ", "one\ntwo", "x".repeat(161)]) {
    expect(tool.parameters.safeParse({ now }).success).toBe(false);
  }
  await tool.execute(tool.parameters.parse({ now: "  Running checks  " }), {
    signal: new AbortController().signal,
    toolCallId: "a",
  });
  expect(report).toHaveBeenCalledWith({ now: "Running checks" });
});
