import { describe, expect, it } from "vitest";
import { routeSessionClick, sessionView, sidebarViewFor } from "./sidebar-routing";

describe("routeSessionClick", () => {
  it("brings forward the window a session is already open in", () => {
    expect(routeSessionClick({ windowLabel: "project-3", here: false }, "main")).toEqual({
      kind: "focus",
      label: "project-3",
    });
  });

  it("opens any other session here, even while this window is working", () => {
    // The run it leaves keeps going in the background (the daemon detaches it).
    expect(routeSessionClick({ windowLabel: null, here: false }, "main")).toEqual({
      kind: "here",
    });
  });

  it("does nothing for this window's own session", () => {
    expect(routeSessionClick({ windowLabel: "main", here: true }, "main")).toEqual({
      kind: "stay",
    });
  });
});

describe("sidebarViewFor", () => {
  const base = {
    picked: null,
    needsProject: false,
    loaded: true,
    loadingView: null,
    goal: false,
    mode: "code" as const,
  };

  it("keeps the goals list while a clicked goal loads (regression: list jumped to the top)", () => {
    // Its state is cleared on the switch, so for a moment it looks like a code session.
    expect(sidebarViewFor({ ...base, loaded: false, loadingView: "goal" })).toBe("goal");
    expect(sidebarViewFor({ ...base, loadingView: "goal", goal: true })).toBe("goal");
  });

  it("follows the workspace once it has loaded, whatever it was switching to", () => {
    expect(sidebarViewFor({ ...base, loadingView: "goal" })).toBe("code");
    expect(sidebarViewFor({ ...base, mode: "chat", loadingView: "code" })).toBe("chat");
  });

  it("lets a picker or Home choose its own list", () => {
    expect(sidebarViewFor({ ...base, picked: "motion", loaded: false, loadingView: "goal" })).toBe(
      "motion",
    );
    expect(sidebarViewFor({ ...base, needsProject: true, loadingView: "goal" })).toBe("code");
  });

  it("files a session under its own mode's list", () => {
    expect(sessionView({ goal: true, mode: "code" })).toBe("goal");
    expect(sessionView({ mode: "chat" })).toBe("chat");
    expect(sessionView({ mode: "goal" })).toBe("goal");
  });
});
