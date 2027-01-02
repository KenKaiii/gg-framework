// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Dropdown } from "./Dropdown";

afterEach(cleanup);

const OPTIONS = [
  { value: "lofi", label: "Lo-fi", description: "Beats" },
  { value: "jazz", label: "Jazz", disabled: true },
  { value: "synth", label: "Synthwave" },
];

function open(): HTMLElement {
  fireEvent.click(screen.getByRole("button", { name: "Station" }));
  return screen.getByRole("listbox", { name: "Station" });
}

describe("Dropdown", () => {
  it("opens, moves with arrows past disabled options, and commits on Enter", () => {
    const onChange = vi.fn();
    render(<Dropdown label="Station" options={OPTIONS} value="lofi" onChange={onChange} />);

    const list = open();
    fireEvent.keyDown(list, { key: "ArrowDown" });
    expect(list.getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { name: "Synthwave" }).id,
    );

    fireEvent.keyDown(list, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("synth");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("fits the list to the window and scrolls only the list for keyboard selection", () => {
    render(<Dropdown label="Station" options={OPTIONS} value="lofi" onChange={vi.fn()} />);
    const host = screen.getByRole("button", { name: "Station" });
    vi.spyOn(host, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 272, 180, 32));
    const list = open();
    expect(list).toBe(document.activeElement);
    expect(list.parentElement?.style.getPropertyValue("--pop-room")).toBe(`${innerHeight - 320}px`);
    const last = screen.getByRole("option", { name: "Synthwave" });
    Object.defineProperty(list, "clientHeight", { value: 70 });
    Object.defineProperties(last, { offsetTop: { value: 80 }, offsetHeight: { value: 34 } });
    fireEvent.keyDown(list, { key: "End" });
    expect(list.scrollTop).toBe(44);
    fireEvent.keyDown(list, { key: "Home" });
    expect(list.scrollTop).toBe(0);
    fireEvent.keyDown(list, { key: "Escape" });
    expect(host).toBe(document.activeElement);
  });

  it("keeps the first option below a scrollport's header when the menu flips up", () => {
    const { container } = render(
      <Dropdown label="Station" options={OPTIONS} value="lofi" onChange={vi.fn()} />,
    );
    container.style.overflowY = "auto";
    Object.defineProperty(container, "clientHeight", { value: 316 });
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 44, 480, 316));
    const host = screen.getByRole("button", { name: "Station" });
    vi.spyOn(host, "getBoundingClientRect").mockReturnValue(new DOMRect(45, 210, 310, 33));
    const list = open();
    Object.defineProperty(list, "scrollHeight", { value: 500 });
    fireEvent(window, new Event("resize"));
    expect(list.parentElement?.dataset.side).toBe("above");
    expect(list.parentElement?.style.getPropertyValue("--pop-room")).toBe("150px");
  });

  it("fits a list above its positioning parent when the trigger is lower down", () => {
    const { container } = render(
      <Dropdown label="Station" options={OPTIONS} value="lofi" preferAbove onChange={vi.fn()} />,
    );
    const trigger = screen.getByRole("button", { name: "Station" });
    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue(new DOMRect(200, 390, 28, 28));
    vi.spyOn(container, "getBoundingClientRect").mockReturnValue(new DOMRect(16, 200, 358, 220));
    const menu = open().parentElement!;
    Object.defineProperty(menu, "offsetParent", { value: container });
    fireEvent(window, new Event("resize"));
    expect(menu.style.getPropertyValue("--pop-room")).toBe("184px");
  });

  it("opens on the current value, then jumps with Home/End", () => {
    // Deliberately a value that is NOT the first option: opening at index 0
    // would be indistinguishable from opening at the selection otherwise.
    render(<Dropdown label="Station" options={OPTIONS} value="synth" onChange={vi.fn()} />);
    const list = open();

    const synthwave = screen.getByRole("option", { name: "Synthwave" });
    expect(synthwave.getAttribute("aria-selected")).toBe("true");
    expect(list.getAttribute("aria-activedescendant")).toBe(synthwave.id);
    fireEvent.keyDown(list, { key: "Home" });
    expect(list.getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { name: /Lo-fi/ }).id,
    );
    fireEvent.keyDown(list, { key: "End" });
    expect(list.getAttribute("aria-activedescendant")).toBe(
      screen.getByRole("option", { name: "Synthwave" }).id,
    );
  });

  it("cancels on Escape without letting a host modal see the key", () => {
    const onChange = vi.fn();
    const hostEscape = vi.fn();
    document.addEventListener("keydown", hostEscape);
    render(<Dropdown label="Station" options={OPTIONS} value="lofi" onChange={onChange} />);

    fireEvent.keyDown(open(), { key: "Escape" });

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(hostEscape).not.toHaveBeenCalled();
    document.removeEventListener("keydown", hostEscape);
  });

  it("closes on an outside press and ignores a disabled option's click", async () => {
    const onChange = vi.fn();
    render(<Dropdown label="Station" options={OPTIONS} value="lofi" onChange={onChange} />);

    open();
    fireEvent.click(screen.getByRole("option", { name: "Jazz" }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).not.toBeNull();

    // The outside-press listener is armed on the next tick, so the click that
    // opened the list can't immediately close it again.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("puts the form id and description on the trigger", () => {
    render(
      <Dropdown
        id="region-field"
        describedBy="region-help"
        label="Station"
        options={OPTIONS}
        value="lofi"
        onChange={vi.fn()}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Station" });
    expect(trigger.id).toBe("region-field");
    expect(trigger.getAttribute("aria-describedby")).toBe("region-help");
  });

  it("disables the trigger when there are no options", () => {
    render(
      <Dropdown
        label="Station"
        options={[]}
        value=""
        onChange={vi.fn()}
        placeholder="Loading stations…"
      />,
    );
    const trigger = screen.getByRole("button", { name: "Station" });
    expect(trigger).toHaveProperty("disabled", true);
    expect(trigger.textContent).toContain("Loading stations…");
  });
});
