import { describe, expect, it } from "vitest";
import { frostEdges } from "./sidebar-frost";

describe("frostEdges", () => {
  it("frosts nothing when the list fits", () => {
    expect(frostEdges({ scrollTop: 0, scrollHeight: 300, clientHeight: 300 })).toEqual({
      top: false,
      foot: false,
    });
  });

  it("frosts the foot at the top of a long list, the search at its end, both between", () => {
    const long = { scrollHeight: 900, clientHeight: 300 };
    expect(frostEdges({ ...long, scrollTop: 0 })).toEqual({ top: false, foot: true });
    expect(frostEdges({ ...long, scrollTop: 300 })).toEqual({ top: true, foot: true });
    expect(frostEdges({ ...long, scrollTop: 600 })).toEqual({ top: true, foot: false });
  });
});
