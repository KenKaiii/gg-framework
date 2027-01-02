// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SlashMenu } from "./SlashMenu";
import type { SlashCommand } from "./agent";

// jsdom has no layout engine, so scrollIntoView is undefined. The component
// calls it to keep the active row visible; stub it rather than guard the call.
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(cleanup);

const COMMANDS: SlashCommand[] = [
  {
    name: "schedule",
    aliases: ["sched"],
    description: "Run a prompt on a repeating schedule",
    source: "built-in",
  },
  { name: "plan", aliases: [], description: "Plan before building", source: "built-in" },
];

describe("SlashMenu", () => {
  it("names the list, with a small heading hidden from assistive tech", () => {
    const { container } = render(
      <SlashMenu commands={COMMANDS} activeIndex={0} onSelect={vi.fn()} onHover={vi.fn()} />,
    );
    expect(screen.getByRole("listbox", { name: "Commands" })).toBeTruthy();
    const title = container.querySelector(".slash-menu-title");
    expect(title?.textContent).toBe("Commands");
    expect(title?.getAttribute("aria-hidden")).toBe("true");
  });

  it("lists each command with a glyph, its /name and description", () => {
    const { container } = render(
      <SlashMenu commands={COMMANDS} activeIndex={0} onSelect={vi.fn()} onHover={vi.fn()} />,
    );
    expect(screen.getByText("/schedule")).toBeTruthy();
    expect(container.querySelectorAll(".slash-item .menu-lead svg.ui-icon")).toHaveLength(2);
    expect(screen.getByText("Run a prompt on a repeating schedule")).toBeTruthy();
  });

  it("selects a command on click", () => {
    const onSelect = vi.fn();
    render(<SlashMenu commands={COMMANDS} activeIndex={0} onSelect={onSelect} onHover={vi.fn()} />);
    fireEvent.click(screen.getByText("/schedule"));
    expect(onSelect).toHaveBeenCalledWith(COMMANDS[0]);
  });

  it("marks the active row", () => {
    render(<SlashMenu commands={COMMANDS} activeIndex={1} onSelect={vi.fn()} onHover={vi.fn()} />);
    const active = document.querySelectorAll(".slash-item")[1];
    expect(active?.className).toContain("active");
  });
});

describe("SlashMenu options", () => {
  it("exposes each row as an option, the active one selected", () => {
    render(
      <SlashMenu
        commands={COMMANDS}
        activeIndex={1}
        listId="cmds"
        onSelect={vi.fn()}
        onHover={vi.fn()}
      />,
    );
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.id)).toEqual(["cmds-opt-0", "cmds-opt-1"]);
    expect(options[1]?.getAttribute("aria-selected")).toBe("true");
    expect(options[0]?.getAttribute("tabindex")).toBe("-1");
  });

  it("keeps the caret in the message box when a row is pressed", () => {
    render(<SlashMenu commands={COMMANDS} activeIndex={0} onSelect={vi.fn()} onHover={vi.fn()} />);
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    screen.getAllByRole("option")[0]?.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
  });

  it("says so when nothing matches", () => {
    render(
      <SlashMenu commands={[]} query="zz" activeIndex={0} onSelect={vi.fn()} onHover={vi.fn()} />,
    );
    expect(screen.getByText("No commands matching \u201czz\u201d")).toBeTruthy();
  });
});
