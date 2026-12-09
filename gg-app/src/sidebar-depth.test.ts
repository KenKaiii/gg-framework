// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_SIDEBAR_DEPTH,
  SHOW_MORE_STEP,
  SIDEBAR_SESSIONS,
  depthOf,
  showFewerSessions,
  showMoreSessions,
} from "./sidebar-depth";

const stored = (): Map<string, number> =>
  new Map(Object.entries(JSON.parse(localStorage.getItem("gg-sidebar-depth") ?? "{}")));

describe("sidebar depth", () => {
  afterEach(() => localStorage.clear());

  it("steps a project's list by Show more, up to the cap, and back with Show fewer", () => {
    expect(depthOf(stored(), "/p")).toBe(SIDEBAR_SESSIONS);
    showMoreSessions("/p/");
    expect(depthOf(stored(), "/p")).toBe(SIDEBAR_SESSIONS + SHOW_MORE_STEP);
    for (let i = 0; i < 20; i++) showMoreSessions("/p");
    expect(depthOf(stored(), "/p")).toBe(MAX_SIDEBAR_DEPTH);
    showFewerSessions("/p");
    expect(depthOf(stored(), "/p")).toBe(SIDEBAR_SESSIONS);
  });
});
