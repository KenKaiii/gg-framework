import { describe, expect, it } from "vitest";
import type { RecentSession } from "./agent";
import { applyContinuations } from "./session-continuations";

const row = (path: string, preview = "so yeah"): RecentSession => ({
  id: path,
  path,
  preview,
  lastActiveDisplay: "now",
  messageCount: 2,
});

// Regression: after Accept, the plan's file stayed listed beside the build's until a re-read.
describe("applyContinuations", () => {
  it("lists the conversation's new file in place of its old one", () => {
    const out = applyContinuations(
      [row("/s/a"), row("/s/plan")],
      new Map([["/s/plan", "/s/build"]]),
    );
    expect(out.map((r) => r.path)).toEqual(["/s/a", "/s/build"]);
    expect(out[1]?.preview).toBe("so yeah");
  });

  it("follows repeated compactions even if the sidebar still lists older files", () => {
    const moved = new Map([
      ["/s/a", "/s/b"],
      ["/s/b", "/s/c"],
    ]);
    const out = applyContinuations([row("/s/a"), row("/s/b")], moved);
    expect(out.map((r) => r.path)).toEqual(["/s/c"]);
    expect(applyContinuations([...out, row("/s/a")], moved)).toEqual(out);
  });

  it("drops the old file once the lists have the new one", () => {
    const out = applyContinuations(
      [row("/s/build"), row("/s/plan")],
      new Map([["/s/plan", "/s/build"]]),
    );
    expect(out.map((r) => r.path)).toEqual(["/s/build"]);
  });
});
