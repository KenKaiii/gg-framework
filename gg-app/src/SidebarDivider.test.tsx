// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SidebarDivider } from "./SidebarDivider";
import { SIDE_DEFAULT, clampSideWidth, setSidebarWidth } from "./sidebar-width";

afterEach(() => {
  cleanup();
  setSidebarWidth(null);
  localStorage.clear();
});

const divider = (): HTMLElement => screen.getByRole("separator", { name: "Resize the sidebar" });

describe("sidebar width", () => {
  it("keeps the width between 242 and 400", () => {
    expect(clampSideWidth(100)).toBe(242);
    expect(clampSideWidth(512.4)).toBe(400);
    expect(clampSideWidth(300.4)).toBe(300);
  });

  it("steps with the arrow keys, jumps with Home and End, and remembers it", () => {
    render(<SidebarDivider />);
    expect(divider().getAttribute("aria-valuenow")).toBe(String(SIDE_DEFAULT));
    fireEvent.keyDown(divider(), { key: "ArrowRight" });
    expect(divider().getAttribute("aria-valuenow")).toBe("256");
    expect(localStorage.getItem("gg-sidebar-width")).toBe("256");
    fireEvent.keyDown(divider(), { key: "End" });
    expect(divider().getAttribute("aria-valuenow")).toBe("400");
    fireEvent.keyDown(divider(), { key: "Home" });
    fireEvent.keyDown(divider(), { key: "ArrowLeft" });
    expect(divider().getAttribute("aria-valuenow")).toBe("242");
    fireEvent.doubleClick(divider());
    expect(divider().getAttribute("aria-valuenow")).toBe(String(SIDE_DEFAULT));
    expect(localStorage.getItem("gg-sidebar-width")).toBeNull();
  });

  it("moves --side-w on the window while dragged, and keeps the width once let go", () => {
    render(
      <div className="studio-win">
        <SidebarDivider />
      </div>,
    );
    const win = document.querySelector<HTMLElement>(".studio-win")!;
    fireEvent.pointerDown(divider(), { button: 0, clientX: 300, pointerId: 1 });
    expect(win.hasAttribute("data-dragging")).toBe(true);
    fireEvent.pointerMove(divider(), { clientX: 350 });
    expect(win.style.getPropertyValue("--side-w")).toBe("298px");
    fireEvent.pointerMove(divider(), { clientX: 900 });
    expect(win.style.getPropertyValue("--side-w")).toBe("400px");
    fireEvent.pointerUp(divider());
    expect(win.hasAttribute("data-dragging")).toBe(false);
    expect(divider().getAttribute("aria-valuenow")).toBe("400");
  });

  it("follows another window's change", () => {
    render(<SidebarDivider />);
    localStorage.setItem("gg-sidebar-width", "320");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "gg-sidebar-width" }));
    });
    expect(divider().getAttribute("aria-valuenow")).toBe("320");
  });
});
