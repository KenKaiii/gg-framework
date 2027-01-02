import { describe, expect, it } from "vitest";
import { hasDoneMarker, segmentDoneMarkers, findCompletedSteps } from "./plan-steps";

describe("segmentDoneMarkers", () => {
  it("splits a single trailing [DONE:n] marker into text + done segments", () => {
    expect(segmentDoneMarkers("Did the work. [DONE:6]")).toEqual([
      { kind: "text", text: "Did the work. " },
      { kind: "done", stepNum: 6 },
    ]);
  });

  it("splits multiple markers in order", () => {
    expect(segmentDoneMarkers("a [DONE:1] b [DONE:2] c")).toEqual([
      { kind: "text", text: "a " },
      { kind: "done", stepNum: 1 },
      { kind: "text", text: " b " },
      { kind: "done", stepNum: 2 },
      { kind: "text", text: " c" },
    ]);
  });

  it("strips backtick-wrapped markers", () => {
    expect(segmentDoneMarkers("done `[DONE:3]`")).toEqual([
      { kind: "text", text: "done " },
      { kind: "done", stepNum: 3 },
    ]);
  });

  it.each(["**", "__", "*", "_", "***", "~~"])("keeps %s on the prose at either edge", (mark) => {
    const text = `${mark}Passed.${mark}`;
    expect(segmentDoneMarkers(`${mark}[DONE:2] Passed.${mark}`)).toEqual([
      { kind: "done", stepNum: 2 },
      { kind: "text", text: ` ${text}` },
    ]);
    expect(segmentDoneMarkers(`${mark}Passed. [DONE:2]${mark}`)).toEqual([
      { kind: "text", text: `${text} ` },
      { kind: "done", stepNum: 2 },
    ]);
  });

  it("hides formatting that wraps just the marker, not the next word", () => {
    expect(segmentDoneMarkers("Before. **`[DONE:3]`** **After.**")).toEqual([
      { kind: "text", text: "Before. " },
      { kind: "done", stepNum: 3 },
      { kind: "text", text: " **After.**" },
    ]);
  });

  it("unwraps a group of markers without leaving backticks on either side", () => {
    expect(segmentDoneMarkers("Before `[DONE:1] [DONE:2]` After")).toEqual([
      { kind: "text", text: "Before " },
      { kind: "done", stepNum: 1 },
      { kind: "done", stepNum: 2 },
      { kind: "text", text: " After" },
    ]);
  });

  it("keeps adjacent code spans intact on both sides", () => {
    expect(segmentDoneMarkers("`first`[DONE:1]`second`")).toEqual([
      { kind: "text", text: "`first`" },
      { kind: "done", stepNum: 1 },
      { kind: "text", text: "`second`" },
    ]);
  });

  it("moves consecutive markers out of bold text", () => {
    expect(segmentDoneMarkers("**[DONE:2] [done:3] Passed.**")).toEqual([
      { kind: "done", stepNum: 2 },
      { kind: "done", stepNum: 3 },
      { kind: "text", text: " **Passed.**" },
    ]);
  });

  // Regression: this mirrors TranscriptRow's real render path. A prior shared
  // global regex made hasDoneMarker advance lastIndex, causing segmentDoneMarkers
  // to skip the only marker and leak "[DONE:6]" into the prose verbatim.
  it("segments correctly after hasDoneMarker is called first", () => {
    const text = "Did the work. [DONE:6]";
    expect(hasDoneMarker(text)).toBe(true);
    expect(segmentDoneMarkers(text)).toEqual([
      { kind: "text", text: "Did the work. " },
      { kind: "done", stepNum: 6 },
    ]);
    // Idempotent across repeated calls.
    expect(hasDoneMarker(text)).toBe(true);
    expect(segmentDoneMarkers(text)).toEqual([
      { kind: "text", text: "Did the work. " },
      { kind: "done", stepNum: 6 },
    ]);
  });

  it("returns a single text segment when there are no markers", () => {
    expect(segmentDoneMarkers("just prose")).toEqual([{ kind: "text", text: "just prose" }]);
  });
});

describe("findCompletedSteps", () => {
  it("collects every marked step number", () => {
    expect(findCompletedSteps("a [DONE:1] b [DONE:3]")).toEqual([1, 3]);
  });
});
