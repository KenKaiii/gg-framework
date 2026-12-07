import { describe, expect, it } from "vitest";
import { initialEntryView, railStart, sessionModeOf } from "./app-entry-view";

describe("App initial entry view", () => {
  it("opens both primary and secondary windows on Home", () => {
    expect(initialEntryView(false)).toBe("home");
    expect(initialEntryView(true)).toBe("home");
  });
});

describe("railStart", () => {
  it("goes back to an open session of the same mode", () => {
    expect(railStart("chat", { ownMode: "chat", needsProject: false })).toBe("return");
    expect(railStart("motion", { ownMode: "motion", needsProject: false })).toBe("return");
    expect(railStart("code", { ownMode: "code", needsProject: false })).toBe("return");
    expect(railStart("goal", { ownMode: "goal", needsProject: false })).toBe("return");
  });

  it("opens a fresh chat or video from anywhere else", () => {
    expect(railStart("chat", { ownMode: "code", needsProject: true })).toBe("fresh");
    expect(railStart("chat", { ownMode: "chat", needsProject: true })).toBe("fresh");
    expect(railStart("motion", { ownMode: "chat", needsProject: false })).toBe("fresh");
  });

  it("opens the New goal page unless a goal is open", () => {
    expect(railStart("goal", { ownMode: "code", needsProject: true })).toBe("goal-setup");
    expect(railStart("goal", { ownMode: "chat", needsProject: false })).toBe("goal-setup");
  });

  it("shows Code's start page unless a code session is open, never a folder picker", () => {
    expect(railStart("code", { ownMode: "code", needsProject: true })).toBe("code-home");
    expect(railStart("code", { ownMode: "chat", needsProject: false })).toBe("code-home");
    expect(railStart("code", { ownMode: "goal", needsProject: false })).toBe("code-home");
  });
});

describe("railStart for Play", () => {
  it("always opens the room, whatever is open", () => {
    expect(railStart("play", { ownMode: "code", needsProject: false })).toBe("play");
    expect(railStart("play", { ownMode: "play", needsProject: true })).toBe("play");
  });
});

describe("sessionModeOf", () => {
  it("files a Play or Goal session under its own mode, not Code's (regression)", () => {
    expect(sessionModeOf({ play: true, mode: "code" })).toBe("play");
    expect(sessionModeOf({ goal: { id: "g" }, mode: "code" })).toBe("goal");
    expect(sessionModeOf({ mode: "chat" })).toBe("chat");
    // So Code's rail key opens Code's start page instead of returning to the Play session.
    expect(
      railStart("code", {
        ownMode: sessionModeOf({ play: true, mode: "code" }),
        needsProject: false,
      }),
    ).toBe("code-home");
  });
});
