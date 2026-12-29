// @vitest-environment jsdom
import { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PromptOutline } from "./PromptOutline";

const items = Array.from({ length: 60 }, (_, i) => ({
  id: i + 1,
  kind: "user" as const,
  text: `Question ${i + 1}`,
}));
const hidden = new Set<number>();
function show(gutter: number) {
  const scroller = createRef<HTMLDivElement>();
  const jump = vi.fn();
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(240);
  render(
    <>
      <div style={{ paddingRight: gutter }} ref={scroller} />
      <PromptOutline items={items} hidden={hidden} scroller={scroller} onJump={jump} />
    </>,
  );
  return jump;
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("previews on hover and moves focus across the mounted range with the keyboard", () => {
  const jump = show(80);
  const end = screen.getByRole("button", { name: /Prompt 60 of 60/ });
  expect(end.getAttribute("aria-current")).toBe("location");
  fireEvent.mouseEnter(end);
  expect(document.querySelector(".prompt-preview strong")?.textContent).toBe("Question 60");
  fireEvent.mouseLeave(end);
  fireEvent.keyDown(end, { key: "Home" });
  const first = screen.getByRole("button", { name: /Prompt 1 of 60/ });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "ArrowDown" });
  expect(document.activeElement?.getAttribute("data-index")).toBe("1");
  fireEvent.click(document.activeElement!);
  expect(jump).toHaveBeenCalledWith(2);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(document.querySelector(".prompt-preview")).toBeNull();
});

it("keeps all prompts available in a narrow panel even before older rows mount", () => {
  const jump = show(8);
  expect(document.querySelector(".prompt-mark")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Jump to a prompt" }));
  expect(screen.getAllByRole("option")).toHaveLength(60);
  expect(screen.getByRole("listbox").parentElement?.dataset.side).toBe("above");
  fireEvent.click(screen.getAllByRole("option")[0]);
  expect(jump).toHaveBeenCalledWith(1);
});
