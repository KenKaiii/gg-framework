// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useContextMenu } from "./ContextMenu";

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
  }) as DOMRect;

function Opener({ under }: { readonly under: boolean }): React.ReactElement {
  const menu = useContextMenu();
  return (
    <section className="studio-main">
      <button
        type="button"
        onClick={(e) =>
          menu.open(e, "Add teammate", [{ label: "Issue triager", onSelect: () => {} }], { under })
        }
      >
        Add
      </button>
      {menu.menu}
    </section>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("hangs a button's menu under it and keeps it inside the main panel (regression)", () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.classList.contains("studio-main")) return rect(300, 40, 900, 700);
    if (this.getAttribute("role") === "menu") return rect(0, 0, 220, 80);
    return rect(1080, 50, 110, 30); // the button, near the panel's right edge
  });
  render(<Opener under />);
  fireEvent.click(screen.getByRole("button", { name: "Add" }), { clientX: 1100, clientY: 60 });
  const menu = screen.getByRole("menu");
  // Right edges lined up with the button (1190), under it, inside the panel's right (1200).
  expect(menu.style.left).toBe(`${1190 - 220}px`);
  expect(menu.style.top).toBe("84px");
});

function Chooser({ onPick }: { readonly onPick: (v: string) => void }): React.ReactElement {
  const menu = useContextMenu();
  return (
    <section className="studio-main">
      <button
        type="button"
        onClick={(e) =>
          menu.open(e, "View", [
            { label: "Group by project", checked: true, keyHint: "G", onSelect: () => onPick("g") },
            { label: "One list", checked: false, keyHint: "O", onSelect: () => onPick("o") },
            "sep",
            { label: "New section…", onSelect: () => onPick("n") },
          ])
        }
      >
        View
      </button>
      {menu.menu}
    </section>
  );
}

it("offers a set of choices as radio items, ticking the current one", () => {
  const onPick = vi.fn();
  render(<Chooser onPick={onPick} />);
  fireEvent.click(screen.getByText("View"));
  const radios = screen.getAllByRole("menuitemradio");
  expect(radios.map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([
    ["Group by projectG", "true"],
    ["One listO", "false"],
  ]);
  expect(screen.getByRole("menuitem", { name: "New section…" })).toBeTruthy();
  // Arrow keys move through radios and plain items alike.
  const menu = screen.getByRole("menu");
  radios[1]!.focus();
  fireEvent.keyDown(menu, { key: "ArrowDown" });
  expect(document.activeElement?.textContent).toBe("New section…");
  fireEvent.keyDown(menu, { key: "o" });
  expect(onPick).toHaveBeenCalledWith("o");
});
