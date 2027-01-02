// @vitest-environment jsdom
import { holdModalExit } from "./modal-exit.test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { createGoal, selectProject, type GoalSummary } from "./agent";
import { GoalSetup } from "./GoalSetup";

vi.mock("./agent", () => ({
  createGoal: vi.fn(),
  selectProject: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const createGoalMock = vi.mocked(createGoal);
const selectProjectMock = vi.mocked(selectProject);
const openDialogMock = vi.mocked(openDialog);

const GOAL: GoalSummary = {
  id: "api-latency",
  name: "API latency",
  goal: "Bring p95 latency under 200 ms across the whole API",
  context: [{ path: "/repos/api", kind: "folder" }],
  path: "/Users/dev/.gg/goals/api-latency",
  createdAt: "2026-10-10T12:00:00.000Z",
  lastActiveMs: 1,
  status: "idle",
  lastActiveDisplay: "2m ago",
  latestSessionPath: null,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("GoalSetup", () => {
  it("opens as a dialog and waits for both a name and a goal", () => {
    render(<GoalSetup onClose={vi.fn()} onChosen={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "New goal" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    const create = screen.getByRole("button", { name: "Create goal" }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "x" } });
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Goal"), { target: { value: "  " } });
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Goal"), { target: { value: "y" } });
    expect(create.disabled).toBe(false);
  });

  it("creates the goal with its context and opens it", async () => {
    createGoalMock.mockResolvedValue(GOAL);
    selectProjectMock.mockResolvedValue();
    openDialogMock.mockResolvedValue(["/repos/api"]);
    const onChosen = vi.fn();
    render(<GoalSetup onClose={vi.fn()} onChosen={onChosen} />);

    const name = screen.getByLabelText("Name") as HTMLInputElement;
    expect(name.maxLength).toBe(15);
    fireEvent.change(name, { target: { value: "API latency" } });
    expect(screen.getByText("11/15")).toBeDefined();
    fireEvent.change(screen.getByLabelText("Goal"), { target: { value: GOAL.goal } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Add folders" }));
    expect(await screen.findByText("api")).toBeDefined();
    fireEvent.change(screen.getByLabelText(/Instructions/), {
      target: { value: "  Don't touch CI.  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create goal" }));

    await waitFor(() => expect(onChosen).toHaveBeenCalledWith(GOAL.path));
    expect(createGoalMock).toHaveBeenCalledWith({
      name: "API latency",
      goal: GOAL.goal,
      context: ["/repos/api"],
      instructions: "Don't touch CI.",
    });
    expect(selectProjectMock).toHaveBeenCalledWith(GOAL.path);
  });

  it("stays put with the sidecar's reason when creating fails", async () => {
    createGoalMock.mockRejectedValue(new Error("Not found: /gone"));
    const onChosen = vi.fn();
    render(<GoalSetup onClose={vi.fn()} onChosen={onChosen} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText("Goal"), { target: { value: "y" } });
    fireEvent.click(screen.getByRole("button", { name: "Create goal" }));

    expect(await screen.findByText("Not found: /gone")).toBeDefined();
    expect(selectProjectMock).not.toHaveBeenCalled();
    expect(onChosen).not.toHaveBeenCalled();
    expect(
      (screen.getByRole("button", { name: "Create goal" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("does not fade out a busy dialog that cannot be dismissed", () => {
    createGoalMock.mockReturnValueOnce(new Promise(() => {}));
    const onClose = vi.fn();
    render(<GoalSetup onClose={onClose} onChosen={vi.fn()} />);
    const { animations } = holdModalExit(screen.getByRole("dialog"));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Latency" } });
    fireEvent.change(screen.getByLabelText("Goal"), { target: { value: "Reduce latency" } });
    fireEvent.click(screen.getByRole("button", { name: "Create goal" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(animations).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("cancels without creating a goal", () => {
    const close = vi.fn();
    render(<GoalSetup onClose={close} onChosen={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(close).toHaveBeenCalledOnce();
    expect(createGoalMock).not.toHaveBeenCalled();
  });
});
