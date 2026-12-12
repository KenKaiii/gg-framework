// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const api = vi.hoisted(() => ({
  renameSession: vi.fn(),
  trashSession: vi.fn(),
  deleteGoal: vi.fn(),
  openUrl: vi.fn(),
}));
vi.mock("./agent", () => api);
vi.mock("./toast", () => ({ toast: vi.fn() }));
vi.mock("./session-marks", () => ({ forgetSession: vi.fn(), forgetGoal: vi.fn() }));
vi.mock("./session-unread", () => ({ markRead: vi.fn() }));

import {
  DeleteGoalModal,
  DeleteSessionModal,
  DeleteSessionsModal,
  RenameSessionModal,
  type DeleteTarget,
} from "./SessionDialogs";
import { forgetGoal, forgetSession } from "./session-marks";
import { toast } from "./toast";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("session dialogs", () => {
  it("renames with the typed title, tidied, then refreshes and closes", async () => {
    api.renameSession.mockResolvedValue("Voice mode");
    const onDone = vi.fn();
    const onClose = vi.fn();
    render(
      <RenameSessionModal
        path="/s/a.jsonl"
        title="how do i use voice mode"
        onClose={onClose}
        onDone={onDone}
      />,
    );
    const field = screen.getByLabelText(/Title/);
    fireEvent.change(field, { target: { value: "  Voice   mode " } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.renameSession).toHaveBeenCalledWith("/s/a.jsonl", "Voice mode");
    expect(onDone).toHaveBeenCalled();
  });

  it("says why a delete failed and stays open", async () => {
    api.trashSession.mockRejectedValue(
      new Error("This session is open in a window. Close it first."),
    );
    const onClose = vi.fn();
    render(
      <DeleteSessionModal path="/s/a.jsonl" title="Greeting" onClose={onClose} onDone={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Couldn't delete it: This session is open/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(forgetSession).not.toHaveBeenCalled();
  });

  it("moves a deleted session to the trash and forgets its marks", async () => {
    api.trashSession.mockResolvedValue("/u/.gg/trash/sessions/x");
    const onClose = vi.fn();
    render(
      <DeleteSessionModal path="/s/a.jsonl" title="Greeting" onClose={onClose} onDone={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(forgetSession).toHaveBeenCalledWith("/s/a.jsonl");
    // Short and fixed: never the session's (possibly huge) first prompt or the trash path.
    expect(toast).toHaveBeenCalledWith("Session deleted.", "success");
  });

  it("deletes a goal as a goal, drops its pin, then refreshes and closes", async () => {
    api.deleteGoal.mockResolvedValue(undefined);
    const onDone = vi.fn();
    const onClose = vi.fn();
    render(<DeleteGoalModal id="g1" name="Ship billing" onClose={onClose} onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.deleteGoal).toHaveBeenCalledWith("g1");
    expect(api.trashSession).not.toHaveBeenCalled();
    expect(forgetGoal).toHaveBeenCalledWith("g1");
    expect(onDone).toHaveBeenCalled();
  });

  it("keeps the goal dialog open with the reason when the delete is refused", async () => {
    api.deleteGoal.mockRejectedValue(new Error("This goal is still working. Stop it first."));
    const onClose = vi.fn();
    render(<DeleteGoalModal id="g1" name="Ship billing" onClose={onClose} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/still working/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("moves the window off its own session before deleting it", async () => {
    const order: string[] = [];
    api.trashSession.mockImplementation(async () => {
      order.push("trash");
      return "/trash";
    });
    const beforeDelete = vi.fn(async () => {
      order.push("leave");
    });
    const onClose = vi.fn();
    render(
      <DeleteSessionModal
        path="/s/a.jsonl"
        title="Open one"
        onClose={onClose}
        onDone={vi.fn()}
        beforeDelete={beforeDelete}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(order).toEqual(["leave", "trash"]);
  });
});

describe("deleting several sessions", () => {
  const target = (path: string, over: Partial<DeleteTarget> = {}): DeleteTarget => ({
    path,
    title: path.slice(3, -6),
    here: false,
    blocked: null,
    ...over,
  });

  it("trashes each in turn, leaving blocked ones, and leaves the open one first", async () => {
    api.trashSession.mockResolvedValue(undefined);
    const order: string[] = [];
    const beforeDeleteHere = vi.fn(async () => {
      order.push("leave");
    });
    api.trashSession.mockImplementation(async (p: string) => {
      order.push(p);
    });
    const onDone = vi.fn();
    const onClose = vi.fn();
    render(
      <DeleteSessionsModal
        sessions={[
          target("/s/a.jsonl", { here: true }),
          target("/s/b.jsonl"),
          target("/s/c.jsonl", { blocked: "Close its window first" }),
        ]}
        onClose={onClose}
        onDone={onDone}
        beforeDeleteHere={beforeDeleteHere}
      />,
    );
    expect(screen.getByText(/1 stays: “c” \(Close its window first\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete 2" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(order).toEqual(["leave", "/s/a.jsonl", "/s/b.jsonl"]);
    expect(onDone).toHaveBeenCalledWith(["/s/a.jsonl", "/s/b.jsonl"]);
    expect(forgetSession).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenCalledWith("2 sessions deleted.", "success");
  });

  it("says which failed, keeps the rest deleted, and stays open on the failed ones", async () => {
    api.trashSession.mockImplementation(async (p: string) => {
      if (p === "/s/b.jsonl") throw new Error("busy");
    });
    const onDone = vi.fn();
    const onClose = vi.fn();
    render(
      <DeleteSessionsModal
        sessions={[target("/s/a.jsonl"), target("/s/b.jsonl")]}
        onClose={onClose}
        onDone={onDone}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete 2" }));
    expect(await screen.findByText("Deleted 1 of 2. Couldn't delete “b”: busy")).toBeTruthy();
    expect(onDone).toHaveBeenCalledWith(["/s/a.jsonl"]);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
