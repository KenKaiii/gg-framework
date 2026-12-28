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

it("repeats the TLDR limit in its result only while TLDR mode is on", async () => {
  let on = true;
  const tool = createUpdateProgressTool(
    () => {},
    () => on,
  );
  const run = () =>
    tool.execute({ now: "Testing" }, { signal: new AbortController().signal, toolCallId: "a" });
  expect(await run()).toContain("under 80 words");
  on = false;
  expect(await run()).toBe("Status updated.");
});
