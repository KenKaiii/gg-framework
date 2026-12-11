import { describe, expect, it } from "vitest";
import {
  closePanel,
  openTab,
  shownTab,
  stepTab,
  toggleTab,
  type SidePanelOpen,
} from "./side-panel";

const closed: SidePanelOpen = { preview: false, agentView: false, map: false, git: false };

describe("side panel", () => {
  it("shows nothing while everything is closed", () => {
    expect(shownTab(closed)).toBeNull();
  });

  it("shows the preview as App or GG's view, ahead of the map and Git", () => {
    expect(shownTab({ ...closed, preview: true })).toBe("app");
    expect(shownTab({ ...closed, preview: true, agentView: true })).toBe("agent");
    expect(shownTab({ ...closed, preview: true, map: true, git: true })).toBe("app");
    expect(shownTab({ ...closed, map: true, git: true })).toBe("map");
    expect(shownTab({ ...closed, git: true })).toBe("git");
  });

  it("opening a tab closes the others", () => {
    const map = openTab({ ...closed, preview: true }, "map");
    expect(map).toEqual({ preview: false, agentView: false, map: true, git: false });
    const git = openTab(map, "git");
    expect(git).toEqual({ preview: false, agentView: false, map: false, git: true });
    expect(shownTab(openTab(git, "agent"))).toBe("agent");
    expect(openTab(git, "app")).toEqual({
      preview: true,
      agentView: false,
      map: false,
      git: false,
    });
  });

  it("keeps the last preview view when another tab opens or the panel closes", () => {
    const agent = openTab(closed, "agent");
    expect(openTab(agent, "git").agentView).toBe(true);
    expect(closePanel(agent)).toEqual({ ...closed, agentView: true });
  });

  it("a key toggles its own tab and switches from any other", () => {
    const git = toggleTab(closed, "git");
    expect(shownTab(git)).toBe("git");
    expect(shownTab(toggleTab(git, "git"))).toBeNull();
    expect(shownTab(toggleTab(openTab(closed, "map"), "git"))).toBe("git");
  });

  it("arrow keys wrap across the row; Home and End jump", () => {
    const tabs = ["app", "agent", "map", "git"] as const;
    expect(stepTab(tabs, "git", "ArrowRight")).toBe("app");
    expect(stepTab(tabs, "app", "ArrowLeft")).toBe("git");
    expect(stepTab(tabs, "map", "Home")).toBe("app");
    expect(stepTab(tabs, "app", "End")).toBe("git");
    expect(stepTab(tabs, "app", "Enter")).toBeNull();
  });
});
