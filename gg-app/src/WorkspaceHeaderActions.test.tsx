// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DeckMenu, DeckSwitches, TitleBarActions } from "./WorkspaceHeaderActions";
import { dotLookFor, lookKey } from "./CritterMark";
import { ShipButton } from "./GitShipModal";
import { EMPTY_TALLY, tallyGoal, type GoalTally } from "./goal-progress";
import type { WorkspaceMode } from "./agent";

vi.mock("./agent", () => ({ getGitShipState: vi.fn() }));
vi.mock("./WindowLayoutButton", () => ({ WindowLayoutButton: () => <button>Arrange</button> }));

function renderTitleBar(
  opts: {
    isGoal?: boolean;
    needsGitInit?: boolean;
    running?: boolean;
    goalTally?: GoalTally | null;
    goalState?: "running" | "paused" | "stopped";
    onPause?: (paused: boolean) => void;
    shipKey?: React.ReactElement;
    onShowPanel?: () => void;
  } = {},
): void {
  render(
    <TitleBarActions
      onShowPanel={opts.onShowPanel}
      workspaceMode="code"
      isGoal={opts.isGoal ?? false}
      goalTally={opts.goalTally ?? null}
      goalState={opts.goalState}
      onGoalPauseChange={opts.onPause}
      running={opts.running ?? false}
      needsGitInit={opts.needsGitInit ?? false}
      onInitGit={vi.fn()}
      shipKey={opts.shipKey ?? <button type="button">Commit &amp; push to main</button>}
    />,
  );
}

function renderMenu(
  workspaceMode: WorkspaceMode,
  isGoal = false,
  extra: {
    onAddFolder?: () => void;
    onRemoveFolder?: () => void;
    onOpenLivePreview?: () => void;
    livePreviewRunning?: boolean;
    onExport?: () => void;
  } = {},
): void {
  render(
    <DeckMenu
      workspaceMode={workspaceMode}
      isGoal={isGoal}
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
      onExport={extra.onExport}
      canExport
    />,
  );
}

afterEach(cleanup);

describe("TitleBarActions", () => {
  it("keeps only Git and the side panel button in Code", () => {
    const onShowPanel = vi.fn();
    renderTitleBar({ onShowPanel });
    const panel = screen.getByRole("button", { name: "Show side panel" });
    expect(screen.getAllByRole("button")).toEqual([
      screen.getByRole("button", { name: /Commit & push/ }),
      panel,
    ]);
    fireEvent.click(panel);
    expect(onShowPanel).toHaveBeenCalledOnce();
  });

  it("keeps the Code panel button out of goals", () => {
    renderTitleBar({ isGoal: true, onShowPanel: vi.fn() });
    expect(screen.getAllByRole("button")).toEqual([screen.getByRole("button", { name: /Commit/ })]);
  });

  it("shows the ship key in a git repository", () => {
    renderTitleBar();
    expect(screen.getByRole("button", { name: "Commit & push to main" })).toBeDefined();
  });

  it("offers Initialize Git in a folder that isn't a repository", () => {
    renderTitleBar({ needsGitInit: true });
    expect(screen.getByRole("button", { name: "Initialize Git" })).toBeDefined();
    expect(screen.queryByRole("button", { name: /Commit/ })).toBeNull();
  });

  it("opens Changes from a Goal without needing a pending commit", () => {
    const onChanges = vi.fn();
    renderTitleBar({
      isGoal: true,
      shipKey: (
        <ShipButton
          running={false}
          refreshKey=""
          live={false}
          onShipped={vi.fn()}
          onOpen={onChanges}
        />
      ),
    });
    fireEvent.click(screen.getByRole("button", { name: "Changes" }));
    expect(onChanges).toHaveBeenCalledOnce();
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
  function actionLabels(): (string | null)[] {
    return screen
      .getAllByRole("button")
      .map((b) => b.querySelector(".pop-item-main")?.textContent ?? b.textContent);
  }

  it("holds the full project toolset in a code window", () => {
    renderMenu("code");
    const labels = actionLabels();
    const tasks = screen.getByRole("button", { name: "Tasks, 1 pending" });
    expect(tasks.querySelector(".well")?.textContent).toBe("1");
    expect(tasks.querySelector(".pop-item-meta")?.id).toBe(tasks.getAttribute("aria-describedby"));
    for (const label of ["Checklist", "Notes", "Tasks", "Radio", "Arrange"]) {
      expect(labels).toContain(label);
    }
    // The sidebar's New row, ⌘N and the rail's + start a session.
    expect(labels).not.toContain("New session");
    // The side panel's Map tab and the sidebar's project list cover these.
    expect(labels).not.toContain("Feature map");
    expect(labels).not.toContain("All sessions");
    // GG's own switches live in the Tools popover.
    expect(screen.queryByRole("switch")).toBeNull();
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

  it("offers Brain in a chat window, and no project tools or New chat", () => {
    renderMenu("chat");
    expect(screen.getByRole("button", { name: "Brain" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "New chat" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Checklist" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Autopilot" })).toBeNull();
    // Chats are listed in the sidebar, so there is no way back to a list.
    expect(screen.queryByRole("button", { name: "All chats" })).toBeNull();
    expect(screen.queryByRole("button", { name: "All sessions" })).toBeNull();
  });

  it("keeps project actions together before session actions in keyboard order", () => {
    const onAddFolder = vi.fn();
    renderMenu("code", false, {
      onAddFolder,
      onRemoveFolder: vi.fn(),
      onOpenLivePreview: vi.fn(),
      onExport: vi.fn(),
    });
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual([
      "Project",
      "Session",
    ]);
    expect(actionLabels()).toEqual([
      "Tasks",
      "Checklist",
      "Live preview",
      "Add folder",
      "Remove folder",
      "Notes",
      "Export chat",
      "Radio",
      "Arrange",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Add folder" }));
    expect(onAddFolder).toHaveBeenCalledOnce();
  });

  it("groups Chat actions before workspace controls and keeps the shorter Motion list together", () => {
    renderMenu("chat", false, { onExport: vi.fn() });
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Chat", "Workspace"]);
    expect(actionLabels()).toEqual([
      "Brain",
      "Notes",
      "Export chat",
      "Add folder",
      "Radio",
      "Arrange",
    ]);
    cleanup();
    renderMenu("motion", false, { onExport: vi.fn() });
    expect(screen.queryByRole("heading")).toBeNull();
    expect(actionLabels()).toEqual(["Notes", "Export chat", "Radio", "Arrange"]);
  });

  it("offers Remove folder right after Add folder only once a folder is added", () => {
    renderMenu("code");
    expect(screen.queryByRole("button", { name: "Remove folder" })).toBeNull();
    cleanup();
    const onRemoveFolder = vi.fn();
    renderMenu("chat", false, { onRemoveFolder });
    const keys = actionLabels();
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
    const labels = actionLabels();
    expect(labels).toEqual(["Goal settings", "Radio", "Arrange"]);
  });
});

describe("DeckSwitches", () => {
  function renderSwitches(extra: Partial<React.ComponentProps<typeof DeckSwitches>> = {}): void {
    render(
      <DeckSwitches
        running={false}
        autopilot={false}
        autopilotReviewing={false}
        onAutopilotChange={vi.fn()}
        tldr={false}
        onTldrChange={vi.fn()}
        doubleCheck={false}
        onDoubleCheckChange={vi.fn()}
        {...extra}
      />,
    );
  }

  it("holds Autopilot, TLDR and Double-check, in that order, each saying what it does", () => {
    renderSwitches({ tldr: true });
    const keys = screen.getAllByRole("switch");
    expect(keys.map((k) => k.querySelector(".pop-item-main")?.textContent)).toEqual([
      "Autopilot",
      "TLDR",
      "Double-check",
    ]);
    expect(keys.map((k) => k.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    const tldr = screen.getByRole("switch", { name: "TLDR" });
    expect(tldr.getAttribute("aria-describedby")).toBe(
      tldr.querySelector(".pop-item-meta")?.getAttribute("id"),
    );
    expect(tldr.querySelector(".pop-item-meta")?.textContent).toBe(
      "Replies say only what you need to know",
    );
  });

  it("gives each tool its own critter: up and about while on, resting while off", () => {
    renderSwitches({ doubleCheck: true });
    const poses = screen
      .getAllByRole("switch")
      .map((k) => k.querySelector(".pop-critter")?.getAttribute("data-pose"));
    expect(poses).toEqual(["waiting", "waiting", "busy"]);
    const looks = ["robot", "fox", "owl"].map((id) => lookKey(dotLookFor(id)));
    expect(new Set(looks).size).toBe(3);
  });

  it("toggles each switch", () => {
    const onAutopilotChange = vi.fn();
    const onTldrChange = vi.fn();
    const onDoubleCheckChange = vi.fn();
    renderSwitches({ tldr: true, onAutopilotChange, onTldrChange, onDoubleCheckChange });
    fireEvent.click(screen.getByRole("switch", { name: "Autopilot" }));
    expect(onAutopilotChange).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole("switch", { name: "TLDR" }));
    expect(onTldrChange).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("switch", { name: "Double-check" }));
    expect(onDoubleCheckChange).toHaveBeenCalledWith(true);
  });

  it("locks Autopilot and TLDR during a run, but not Double-check", () => {
    renderSwitches({ running: true });
    expect(screen.getByRole<HTMLButtonElement>("switch", { name: "Autopilot" }).disabled).toBe(
      true,
    );
    expect(screen.getByRole<HTMLButtonElement>("switch", { name: "TLDR" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("switch", { name: "Double-check" }).disabled).toBe(
      false,
    );
  });
});
