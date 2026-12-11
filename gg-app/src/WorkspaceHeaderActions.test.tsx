// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DeckMenu, TitleBarActions } from "./WorkspaceHeaderActions";
import { EMPTY_TALLY, tallyGoal, type GoalTally } from "./goal-progress";
import type { WorkspaceMode } from "./agent";

vi.mock("./WindowLayoutButton", () => ({ WindowLayoutButton: () => <button>Arrange</button> }));

function renderTitleBar(
  opts: {
    isGoal?: boolean;
    needsGitInit?: boolean;
    running?: boolean;
    goalTally?: GoalTally | null;
    goalState?: "running" | "paused" | "stopped";
    onPause?: (paused: boolean) => void;
    liveKey?: React.ComponentProps<typeof TitleBarActions>["liveKey"];
    mapKey?: React.ComponentProps<typeof TitleBarActions>["mapKey"];
  } = {},
): void {
  render(
    <TitleBarActions
      liveKey={opts.liveKey}
      mapKey={opts.mapKey}
      workspaceMode="code"
      isGoal={opts.isGoal ?? false}
      goalTally={opts.goalTally ?? null}
      goalState={opts.goalState}
      onGoalPauseChange={opts.onPause}
      xpChips={[]}
      running={opts.running ?? false}
      needsGitInit={opts.needsGitInit ?? false}
      onInitGit={vi.fn()}
      shipKey={<button type="button">Commit &amp; push to main</button>}
    />,
  );
}

function renderMenu(
  workspaceMode: WorkspaceMode,
  isGoal = false,
  extra: {
    tldr?: boolean;
    onTldrChange?: (next: boolean) => void;
    onAddFolder?: () => void;
    onRemoveFolder?: () => void;
    onOpenLivePreview?: () => void;
    livePreviewRunning?: boolean;
  } = {},
): void {
  render(
    <DeckMenu
      workspaceMode={workspaceMode}
      isGoal={isGoal}
      running={false}
      autopilot={false}
      autopilotReviewing={false}
      onAutopilotChange={vi.fn()}
      tldr={extra.tldr ?? false}
      onTldrChange={extra.onTldrChange ?? vi.fn()}
      onNewSession={vi.fn()}
      onOpenNotes={vi.fn()}
      onOpenMemories={vi.fn()}
      projectTasks={[{ id: "t", title: "Open one", prompt: "", status: "pending", createdAt: "" }]}
      onOpenTasks={vi.fn()}
      showChecklist={false}
      onOpenChecklist={vi.fn()}
      onOpenLivePreview={extra.onOpenLivePreview}
      livePreviewRunning={extra.livePreviewRunning}
      onOpenRadio={vi.fn()}
      onOpenGoalSettings={isGoal ? vi.fn() : undefined}
      onAddFolder={extra.onAddFolder ?? vi.fn()}
      onRemoveFolder={extra.onRemoveFolder}
    />,
  );
}

afterEach(cleanup);

describe("TitleBarActions Live key", () => {
  it("sits left of the ship key and opens and closes the preview", () => {
    const onToggle = vi.fn();
    renderTitleBar({ liveKey: { state: "live", open: false, onToggle } });
    const key = screen.getByRole("button", { name: /Live preview, running/ });
    expect(key.textContent).toBe("Live");
    expect(key.getAttribute("aria-expanded")).toBe("false");
    expect(key.getAttribute("aria-label")).toBe("Live preview, running. Show the preview");
    const buttons = screen.getAllByRole("button");
    expect(buttons.indexOf(key)).toBeLessThan(
      buttons.indexOf(screen.getByRole("button", { name: /Commit & push/ })),
    );
    fireEvent.click(key);
    expect(onToggle).toHaveBeenCalled();
  });

  it("leaves the title row while the preview panel shows: the panel's head carries it", () => {
    renderTitleBar({ liveKey: { state: "live", open: true, onToggle: vi.fn(), inPanel: true } });
    expect(screen.queryByRole("button", { name: /Live preview/ })).toBeNull();
  });

  it("names every state, and stays out of goals", () => {
    renderTitleBar({ liveKey: { state: "stopped", open: true, onToggle: vi.fn() } });
    expect(
      screen.getByRole("button", { name: "Live preview, the dev server stopped. Hide the preview" })
        .textContent,
    ).toBe("Stopped");
    cleanup();
    renderTitleBar({ liveKey: { state: "none", open: false, onToggle: vi.fn() } });
    expect(screen.getByRole("button", { name: /nothing to show/ }).textContent).toBe("Preview");
    cleanup();
    renderTitleBar({ isGoal: true, liveKey: { state: "live", open: false, onToggle: vi.fn() } });
    expect(screen.queryByRole("button", { name: /Live preview/ })).toBeNull();
  });
});

describe("TitleBarActions", () => {
  it("shows the ship key in a git repository", () => {
    renderTitleBar();
    expect(screen.getByRole("button", { name: "Commit & push to main" })).toBeDefined();
  });

  it("offers Initialize Git in a folder that isn't a repository", () => {
    renderTitleBar({ needsGitInit: true });
    expect(screen.getByRole("button", { name: "Initialize Git" })).toBeDefined();
    expect(screen.queryByRole("button", { name: /Commit/ })).toBeNull();
  });

  it("shows no goal readout before the goal starts", () => {
    renderTitleBar({ isGoal: true });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("button", { name: /the goal/ })).toBeNull();
  });

  it("has no Chat / Workers switch: a goal window is its chat", () => {
    renderTitleBar({ isGoal: true, goalTally: EMPTY_TALLY, onPause: vi.fn() });
    expect(screen.queryByRole("button", { name: "Workers" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Chat" })).toBeNull();
  });

  it("reads out only the counts that aren't zero, with a mark for the goal's state", () => {
    const tally = tallyGoal(EMPTY_TALLY, [
      { key: "a", phase: "working" },
      { key: "b", phase: "working" },
      { key: "c", phase: "done" },
    ]);
    renderTitleBar({ isGoal: true, goalTally: tally, goalState: "running" });
    const status = screen.getByRole("status", { name: "2 working · 1 done" });
    expect(status.textContent).toBe("2 working1 done");
    expect(status.querySelector("canvas.ring")).not.toBeNull();
    cleanup();
    // Nothing working: no "0 working"; failed tasks show once there are any.
    const failed = tallyGoal(tally, [
      { key: "a", phase: "failed" },
      { key: "b", phase: "done" },
      { key: "c", phase: "done" },
    ]);
    renderTitleBar({ isGoal: true, goalTally: failed, goalState: "stopped" });
    expect(screen.getByRole("status", { name: "2 done · 1 failed" })).toBeTruthy();
    cleanup();
    const finished = tallyGoal(EMPTY_TALLY, [{ key: "a", phase: "done" }]);
    renderTitleBar({ isGoal: true, goalTally: finished, goalState: "paused" });
    expect(screen.getByRole("status", { name: "Paused · 1 done" })).toBeTruthy();
  });

  it("pauses a running goal and resumes a paused one, from the readout", () => {
    const onPause = vi.fn();
    renderTitleBar({ isGoal: true, goalTally: EMPTY_TALLY, goalState: "running", onPause });
    fireEvent.click(screen.getByRole("button", { name: "Pause the goal" }));
    expect(onPause).toHaveBeenCalledWith(true);
    cleanup();
    renderTitleBar({ isGoal: true, goalTally: EMPTY_TALLY, goalState: "paused", onPause });
    fireEvent.click(screen.getByRole("button", { name: "Resume the goal" }));
    expect(onPause).toHaveBeenLastCalledWith(false);
  });
});

describe("DeckMenu", () => {
  it("holds the full project toolset in a code window", () => {
    renderMenu("code");
    const labels = screen.getAllByRole("button").map((b) => b.textContent);
    for (const label of ["New session", "Checklist", "Notes", "Tasks1", "Radio", "Arrange"]) {
      expect(labels).toContain(label);
    }
    // The side panel's Map tab and the sidebar's project list cover these.
    expect(labels).not.toContain("Feature map");
    expect(labels).not.toContain("All sessions");
    expect(screen.getByRole("switch", { name: "Autopilot" }).getAttribute("aria-checked")).toBe(
      "false",
    );
  });

  it("offers the TLDR switch in a code window only, and toggles it", () => {
    const onTldrChange = vi.fn();
    renderMenu("code", false, { tldr: true, onTldrChange });
    const key = screen.getByRole("switch", { name: "TLDR" });
    expect(key.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(key);
    expect(onTldrChange).toHaveBeenCalledWith(false);
    cleanup();
    renderMenu("chat");
    expect(screen.queryByRole("switch", { name: "TLDR" })).toBeNull();
    cleanup();
    renderMenu("code", true);
    expect(screen.queryByRole("switch", { name: "TLDR" })).toBeNull();
  });

  it("offers Live preview in a code window, lit while it runs", () => {
    const onOpenLivePreview = vi.fn();
    renderMenu("code", false, { onOpenLivePreview, livePreviewRunning: true });
    const key = screen.getByRole("button", { name: "Live preview, running" });
    expect(key.querySelector(".key-state")?.textContent).toBe("On");
    fireEvent.click(key);
    expect(onOpenLivePreview).toHaveBeenCalledOnce();
    cleanup();
    renderMenu("chat", false, { onOpenLivePreview });
    expect(screen.queryByRole("button", { name: /Live preview/ })).toBeNull();
  });

  it("offers Brain and New chat in a chat window, and no project tools", () => {
    renderMenu("chat");
    expect(screen.getByRole("button", { name: "Brain" })).toBeDefined();
    expect(screen.getByRole("button", { name: "New chat" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Checklist" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Autopilot" })).toBeNull();
    // Chats are listed in the sidebar, so there is no way back to a list.
    expect(screen.queryByRole("button", { name: "All chats" })).toBeNull();
    expect(screen.queryByRole("button", { name: "All sessions" })).toBeNull();
  });

  it("offers Add folder fifth in a code window, and runs it from the button", () => {
    const onAddFolder = vi.fn();
    renderMenu("code", false, { onAddFolder });
    // Every key in on-screen order (Autopilot and TLDR are switches, not buttons).
    const keys = [...document.querySelectorAll("button")].map((b) => b.textContent);
    expect(keys.slice(0, 6)).toEqual([
      "New session",
      "Autopilot",
      "TLDR",
      "Checklist",
      "Add folder",
      "Notes",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Add folder" }));
    expect(onAddFolder).toHaveBeenCalledOnce();
  });

  it("offers Remove folder right after Add folder only once a folder is added", () => {
    renderMenu("code");
    expect(screen.queryByRole("button", { name: "Remove folder" })).toBeNull();
    cleanup();
    const onRemoveFolder = vi.fn();
    renderMenu("chat", false, { onRemoveFolder });
    const keys = [...document.querySelectorAll("button")].map((b) => b.textContent);
    expect(keys[keys.indexOf("Add folder") + 1]).toBe("Remove folder");
    fireEvent.click(screen.getByRole("button", { name: "Remove folder" }));
    expect(onRemoveFolder).toHaveBeenCalledOnce();
  });

  it("offers Add folder in a chat window too, but not in Motion or a Goal", () => {
    renderMenu("chat");
    expect(screen.getByRole("button", { name: "Add folder" })).toBeDefined();
    cleanup();
    renderMenu("motion");
    expect(screen.queryByRole("button", { name: "Add folder" })).toBeNull();
  });

  it("keeps a Goal window to its settings, radio, layout and the way back", () => {
    renderMenu("code", true);
    const labels = screen.getAllByRole("button").map((b) => b.textContent);
    expect(labels).toEqual(["Goal settings", "Radio", "Arrange"]);
  });
});

describe("Feature map keys", () => {
  it("toggles the map from the title bar, and never in a goal", () => {
    const onToggle = vi.fn();
    renderTitleBar({ mapKey: { open: false, onToggle } });
    const key = screen.getByRole("button", { name: "Feature map. Show the feature map" });
    expect(key.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(key);
    expect(onToggle).toHaveBeenCalled();
    cleanup();
    renderTitleBar({ isGoal: true, mapKey: { open: true, onToggle } });
    expect(screen.queryByRole("button", { name: /Feature map/ })).toBeNull();
  });
});
