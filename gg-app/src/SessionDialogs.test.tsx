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
  trashSessions,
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
    expect(onDone).toHaveBeenCalledWith("Voice mode");
  });

  // Regression: Delete waited on the trash with the dialog up ("Deleting…"),
  // and the open session's switch rebuilt the dialog mid-delete.
  it("closes at once on Delete and leaves the work to the caller", () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    render(<DeleteSessionModal title="Greeting" onClose={onClose} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(api.trashSession).not.toHaveBeenCalled();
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
});

describe("deleting several sessions", () => {
  const target = (path: string, over: Partial<DeleteTarget> = {}): DeleteTarget => ({
    path,
    title: path.slice(3, -6),
    here: false,
    blocked: null,
    ...over,
  });

  it("confirms only the ones that can go, naming the blocked ones", () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    render(
      <DeleteSessionsModal
        sessions={[
          target("/s/a.jsonl", { here: true }),
          target("/s/b.jsonl"),
          target("/s/c.jsonl", { blocked: "Close its window first" }),
        ]}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByText(/1 stays: “c” \(Close its window first\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete 2" }));
    expect(onConfirm.mock.calls[0]![0].map((t: DeleteTarget) => t.path)).toEqual([
      "/s/a.jsonl",
      "/s/b.jsonl",
    ]);
    expect(onClose).toHaveBeenCalled();
  });
});

describe("trashSessions", () => {
  const target = (path: string, over: Partial<DeleteTarget> = {}): DeleteTarget => ({
    path,
    title: path.slice(3, -6),
    here: false,
    blocked: null,
    ...over,
  });

  it("leaves the open one first, then trashes each in turn and forgets its marks", async () => {
    const order: string[] = [];
    api.trashSession.mockImplementation(async (p: string) => {
      order.push(p);
    });
    const leave = vi.fn(async () => {
      order.push("leave");
    });
    const result = await trashSessions(
      [target("/s/a.jsonl", { here: true }), target("/s/b.jsonl")],
      leave,
    );
    expect(order).toEqual(["leave", "/s/a.jsonl", "/s/b.jsonl"]);
    expect(result).toEqual({ deleted: ["/s/a.jsonl", "/s/b.jsonl"], failed: [] });
    expect(forgetSession).toHaveBeenCalledTimes(2);
    expect(toast).toHaveBeenCalledWith("2 sessions deleted.", "success");
  });

  it("says why one failed, without naming it", async () => {
    api.trashSession.mockRejectedValue(new Error("This session is open in a window."));
    const result = await trashSessions([target("/s/a.jsonl")]);
    expect(result.failed.map((t) => t.path)).toEqual(["/s/a.jsonl"]);
    expect(forgetSession).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      "Couldn't delete it: This session is open in a window.",
      "error",
    );
  });

  it("keeps the rest deleted when some fail", async () => {
    api.trashSession.mockImplementation(async (p: string) => {
      if (p === "/s/b.jsonl") throw new Error("busy");
    });
    const result = await trashSessions([target("/s/a.jsonl"), target("/s/b.jsonl")]);
    expect(result.deleted).toEqual(["/s/a.jsonl"]);
    expect(toast).toHaveBeenCalledWith("Deleted 1 of 2. Couldn't delete the rest: busy", "error");
  });

  it("deletes nothing when the window can't leave its own session", async () => {
    const result = await trashSessions([target("/s/a.jsonl", { here: true })], async () => {
      throw new Error("offline");
    });
    expect(result.deleted).toEqual([]);
    expect(api.trashSession).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith("Couldn't leave the open session: offline", "error");
  });
});
