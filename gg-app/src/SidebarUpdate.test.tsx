// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./agent", () => ({ openUrl: vi.fn(async () => {}) }));
import { SidebarUpdate } from "./SidebarUpdate";
import type { UpdatePhase } from "./update";

const update = (phase: UpdatePhase, progress: number | null = null) => ({
  phase,
  version: "1.2.0",
  progress,
  install: vi.fn(async () => {}),
});

afterEach(cleanup);

describe("SidebarUpdate", () => {
  it("offers the new version and installs it on click", () => {
    const u = update("available");
    render(<SidebarUpdate appUpdate={u} />);
    const key = screen.getByRole("button", { name: /Update to v1.2.0/ });
    fireEvent.click(key);
    expect(u.install).toHaveBeenCalledTimes(1);
  });

  it("shows the download's progress and can't be clicked twice", () => {
    render(<SidebarUpdate appUpdate={update("installing", 42.4)} />);
    const key = screen.getByRole("button", { name: "Updating 42%" });
    expect((key as HTMLButtonElement).disabled).toBe(true);
    expect(key.hasAttribute("data-installing")).toBe(true);
    expect(key.querySelectorAll(".update-dots i[data-on]")).toHaveLength(4);
  });

  it("says it's restarting once the download is done", () => {
    render(<SidebarUpdate appUpdate={update("installing", 100)} />);
    expect(screen.getByRole("button", { name: "Restarting…" })).toBeTruthy();
  });

  it("renders nothing without an update out", () => {
    const { container } = render(<SidebarUpdate appUpdate={update("idle")} />);
    expect(container.firstChild).toBeNull();
  });

  // The workspace's update bar is gone: a failed install must still say so here.
  it("says a failed install failed, with Retry and the manual download", () => {
    const u = { ...update("error"), error: "network down" };
    render(<SidebarUpdate appUpdate={u} />);
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Update to v1.2.0 failed. Retry" }));
    expect(u.install).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Download the update manually" })).toBeTruthy();
  });
});
