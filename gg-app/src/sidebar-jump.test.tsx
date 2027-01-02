// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOLD_MS, jumpDigit, useJumpKeys } from "./sidebar-jump";

function List({ onRow }: { onRow: (n: number) => void }): React.ReactElement {
  const ref = useRef<HTMLElement>(null);
  useJumpKeys(ref);
  return (
    <nav ref={ref}>
      <div data-folding="closing">
        <button className="srow" data-glide="s:shut" onClick={() => onRow(-1)} />
      </div>
      {Array.from({ length: 11 }, (_, i) => (
        <button key={i} className="srow" data-glide={`s:${i}`} onClick={() => onRow(i + 1)} />
      ))}
      <button className="srow srow-more" data-glide="more:x" />
    </nav>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  document.documentElement.classList.add("platform-macos");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.documentElement.classList.remove("platform-macos");
});

const nav = (): HTMLElement => document.querySelector("nav")!;
const hints = (): string[] =>
  [...nav().querySelectorAll<HTMLElement>("[data-jump-key]")].map((el) => el.dataset.jumpKey!);

describe("jump keys", () => {
  it("numbers the first nine rows once ⌘ is held alone, skipping a group folding shut", () => {
    render(<List onRow={vi.fn()} />);
    fireEvent.keyDown(window, { key: "Meta", metaKey: true });
    act(() => vi.advanceTimersByTime(HOLD_MS - 1));
    expect(nav().hasAttribute("data-jump-hints")).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(nav().hasAttribute("data-jump-hints")).toBe(true);
    expect(hints()).toEqual(["⌘1", "⌘2", "⌘3", "⌘4", "⌘5", "⌘6", "⌘7", "⌘8", "⌘9"]);
    fireEvent.keyUp(window, { key: "Meta" });
    expect(hints()).toEqual([]);
    expect(nav().hasAttribute("data-jump-hints")).toBe(false);
  });

  it("never shows them for a ⌘-click or a ⌘-shortcut", () => {
    render(<List onRow={vi.fn()} />);
    fireEvent.keyDown(window, { key: "Meta", metaKey: true });
    fireEvent.pointerDown(nav());
    act(() => vi.advanceTimersByTime(HOLD_MS));
    expect(hints()).toEqual([]);
    fireEvent.keyDown(window, { key: "Meta", metaKey: true });
    fireEvent.keyDown(window, { key: "k", code: "KeyK", metaKey: true });
    act(() => vi.advanceTimersByTime(HOLD_MS));
    expect(hints()).toEqual([]);
  });

  it("opens the nth row with ⌘ and its digit", () => {
    const onRow = vi.fn();
    render(<List onRow={onRow} />);
    fireEvent.keyDown(window, { key: "3", code: "Digit3", metaKey: true });
    expect(onRow).toHaveBeenCalledWith(3);
    fireEvent.keyDown(window, { key: "3", code: "Digit3" });
    fireEvent.keyDown(window, { key: "3", code: "Digit3", metaKey: true, shiftKey: true });
    expect(onRow).toHaveBeenCalledTimes(1);
  });

  it("reads the digit by its key, whatever the layout", () => {
    expect(jumpDigit({ key: "&", code: "Digit1" })).toBe(1);
    expect(jumpDigit({ key: "0", code: "Digit0" })).toBeNull();
    expect(jumpDigit({ key: "a", code: "KeyA" })).toBeNull();
  });
});
