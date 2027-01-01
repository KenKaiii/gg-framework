// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useLayoutEffect, useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TranscriptPool } from "./TranscriptPool";

afterEach(cleanup);

it("parks direct children, suspends their effects and replaces only the live controls", () => {
  const events = vi.fn();
  const attach = vi.fn();
  const scroll = vi.fn();
  const wheel = vi.fn();
  function Row({ name }: { name: string }) {
    const ref = useRef<HTMLButtonElement>(null);
    useLayoutEffect(() => {
      expect(ref.current?.isConnected).toBe(true);
      const onChunk = () => events(name);
      window.addEventListener("chunk", onChunk);
      return () => window.removeEventListener("chunk", onChunk);
    }, [name]);
    return (
      <button ref={ref} onClick={() => events(name)}>
        {name}
      </button>
    );
  }
  const show = (active: number, parked: number[], name: string) => (
    <TranscriptPool
      active={active}
      parked={parked}
      attach={attach}
      onScroll={scroll}
      onWheel={wheel}
      footer={<span>{name} footer</span>}
    >
      <Row name={name} />
    </TranscriptPool>
  );
  const page = render(show(1, [], "A"));
  const button = page.getByText("A");
  const host = button.parentElement!;
  expect(host.className).toBe("transcript");
  page.rerender(show(2, [1], "B"));
  expect(host.isConnected).toBe(false);
  expect(host.textContent).not.toContain("footer");
  expect(document.querySelectorAll(".transcript")).toHaveLength(1);
  fireEvent.scroll(host);
  fireEvent.click(button);
  expect(scroll).not.toHaveBeenCalled();
  expect(events).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("chunk"));
  expect(events.mock.calls).toEqual([["B"]]);
  page.rerender(show(1, [2], "fresh A"));
  expect(page.getByText("fresh A")).toBe(button);
  expect(button.parentElement).toBe(host);
  fireEvent.click(button);
  expect(events.mock.calls).toEqual([["B"], ["fresh A"]]);
  page.rerender(show(3, [], "C"));
  expect(host.childElementCount).toBe(0);
  page.unmount();
  expect(attach).toHaveBeenLastCalledWith(null);
  window.dispatchEvent(new Event("chunk"));
  expect(events).toHaveBeenCalledTimes(2);
});

it("detaches the chat during Play and resumes the same row with the latest content", () => {
  const attach = vi.fn();
  const handlers = { attach, onScroll: vi.fn(), onWheel: vi.fn() };
  const show = (suspended: boolean, text: string) => (
    <TranscriptPool {...handlers} active={1} parked={[]} suspended={suspended}>
      <p>{text}</p>
    </TranscriptPool>
  );
  const page = render(show(false, "Before"));
  const row = page.getByText("Before");
  const host = row.parentElement;
  page.rerender(show(true, "Hidden"));
  expect(attach).toHaveBeenLastCalledWith(null);
  expect(page.container.querySelector(".transcript")).toBeNull();
  page.rerender(show(false, "After"));
  expect(attach).toHaveBeenLastCalledWith(host);
  expect(page.getByText("After")).toBe(row);
});
