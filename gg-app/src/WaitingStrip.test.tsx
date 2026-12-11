// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const killTask = vi.hoisted(() => vi.fn(async () => ({ ok: true as const, message: null })));
vi.mock("./agent", () => ({ killTask }));
vi.mock("./toast", () => ({ toast: vi.fn() }));

import { forgetChoices } from "./remembered-toggle";
import { WaitingStrip } from "./WaitingStrip";
import type { BackgroundTask } from "./agent";

const task = (id: string, exitCode: number | null, command = `npm run ${id}`): BackgroundTask => ({
  id,
  pid: 1,
  command,
  startedAt: Date.now(),
  exitCode,
});

afterEach(() => {
  cleanup();
  forgetChoices();
  killTask.mockClear();
});

function openStrip() {
  fireEvent.click(screen.getByRole("button", { expanded: false }));
}

describe("WaitingStrip", () => {
  it("renders nothing when nothing is waiting", () => {
    const { container } = render(
      <WaitingStrip plan={null} tasks={[]} helpers={[]} onOpenDetails={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("folds into one line and unfolds into plan steps and processes", () => {
    render(
      <WaitingStrip
        plan={{ total: 3, done: new Set([1]), steps: ["Engine", "App", "Docs"] }}
        tasks={[task("dev", null), task("watch", null), task("lint", 1)]}
        helpers={[{ id: "h", name: "scout", step: "Reading app.ts" }]}
        onOpenDetails={vi.fn()}
      />,
    );
    expect(screen.getByText("Plan 2 of 3 · 2 running · 1 helper · 1 stopped")).toBeTruthy();
    openStrip();
    expect(screen.getByText("App").closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("scout")).toBeTruthy();
    expect(screen.getByText("Exit 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop all" }));
    expect(killTask).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Stop npm run dev" }));
    expect(killTask).toHaveBeenLastCalledWith("dev");
  });

  it("doesn't list a process the user stopped as failed", async () => {
    const props = { plan: null, helpers: [], onOpenDetails: vi.fn() };
    const { rerender } = render(<WaitingStrip {...props} tasks={[task("dev", null)]} />);
    openStrip();
    fireEvent.click(screen.getByRole("button", { name: "Stop npm run dev" }));
    await waitFor(() => expect(killTask).toHaveBeenCalledWith("dev"));
    await Promise.resolve();
    rerender(<WaitingStrip {...props} tasks={[task("dev", 1)]} />);
    await waitFor(() => expect(screen.queryByText("Exit 1")).toBeNull());
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("dismisses a failed process and an all-done plan", () => {
    render(
      <WaitingStrip
        plan={{ total: 1, done: new Set([1]), steps: ["Ship"] }}
        tasks={[task("lint", 2)]}
        helpers={[]}
        onOpenDetails={vi.fn()}
      />,
    );
    openStrip();
    expect(screen.getByText("All done")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss npm run lint" }));
    expect(screen.queryByText("Exit 2")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("opens the full process panel from Details, and clears finished ones", () => {
    const onOpenDetails = vi.fn();
    render(
      <WaitingStrip
        plan={null}
        tasks={[task("dev", null), task("build", 0)]}
        helpers={[]}
        onOpenDetails={onOpenDetails}
      />,
    );
    openStrip();
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(onOpenDetails).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "1 finished" }));
    expect(screen.getByText("npm run build")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByText("npm run build")).toBeNull();
  });
});
