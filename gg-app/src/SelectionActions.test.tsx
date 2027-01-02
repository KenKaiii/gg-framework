// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SelectionActions } from "./SelectionActions";

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  cleanup();
});

function setup() {
  const rootRef = createRef<HTMLDivElement>();
  const onQuote = vi.fn();
  const onAttach = vi.fn();
  render(
    <>
      <div ref={rootRef}>
        <p data-testid="reply">The build failed on line 12.</p>
        <textarea data-testid="draft" defaultValue="typing here" />
      </div>
      <p data-testid="outside">Outside the chat</p>
      <SelectionActions rootRef={rootRef} onQuote={onQuote} onAttach={onAttach} />
    </>,
  );
  return { onQuote, onAttach };
}

function select(el: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(el);
  // jsdom has no layout; the bar only needs some rect to sit by.
  range.getClientRects = () => [] as unknown as DOMRectList;
  range.getBoundingClientRect = () => new DOMRect(10, 10, 100, 16);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  act(() => {
    document.dispatchEvent(new Event("selectionchange"));
  });
}

describe("SelectionActions", () => {
  it("quotes or attaches text selected in the chat", () => {
    const { onQuote, onAttach } = setup();
    select(screen.getByTestId("reply"));
    fireEvent.click(screen.getByRole("button", { name: "Quote" }));
    expect(onQuote).toHaveBeenCalledWith("The build failed on line 12.");
    expect(screen.queryByRole("toolbar")).toBeNull();

    select(screen.getByTestId("reply"));
    fireEvent.click(screen.getByRole("button", { name: "Attach" }));
    expect(onAttach).toHaveBeenCalledWith("The build failed on line 12.");
  });

  it("stays away from selections outside the chat or in an input", () => {
    setup();
    select(screen.getByTestId("outside"));
    expect(screen.queryByRole("toolbar")).toBeNull();
    select(screen.getByTestId("draft"));
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("hides on Escape", () => {
    setup();
    select(screen.getByTestId("reply"));
    expect(screen.getByRole("toolbar")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("toolbar")).toBeNull();
  });
});
