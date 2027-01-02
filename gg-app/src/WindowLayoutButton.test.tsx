// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { arrangeAllWindows, setupWindows } from "./agent";
import { WindowLayoutButton } from "./WindowLayoutButton";

vi.mock("./agent", () => ({
  arrangeAllWindows: vi.fn().mockResolvedValue(undefined),
  setupWindows: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("./sounds", () => ({ playSound: vi.fn() }));

beforeEach(() => {
  document.documentElement.className = "platform-windows";
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  document.documentElement.className = "";
});

describe("WindowLayoutButton (Windows/Linux fallback)", () => {
  it("commits a window count from the in-webview menu", async () => {
    render(<WindowLayoutButton />);

    fireEvent.click(screen.getByRole("button", { name: "Arrange into multiple project windows" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "4 windows" }));

    await waitFor(() => expect(setupWindows).toHaveBeenCalledWith(4));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("keeps More open when Escape dismisses the layout choices", () => {
    const onKeyDown = vi.fn();
    render(
      <div onKeyDown={onKeyDown}>
        <WindowLayoutButton label="Arrange" />
      </div>,
    );
    const trigger = screen.getByRole("button", { name: "Arrange into multiple project windows" });
    expect(trigger.classList.contains("more-action")).toBe(true);
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "2 windows" }), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onKeyDown).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  });

  it("runs auto-arrange from the fallback menu", async () => {
    render(<WindowLayoutButton />);

    fireEvent.click(screen.getByRole("button", { name: "Arrange into multiple project windows" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Auto-arrange all" }));

    await waitFor(() => expect(arrangeAllWindows).toHaveBeenCalledOnce());
    expect(setupWindows).not.toHaveBeenCalled();
  });
});
