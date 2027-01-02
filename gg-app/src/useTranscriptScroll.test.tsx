// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { createRef, startTransition, useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { createChatLayoutMotion } from "./chat-layout-motion";
import type { Item } from "./transcript-item";
import { TURN_PAGE } from "./transcript-window";
import { useTranscriptScroll } from "./useTranscriptScroll";

const row = (id: number): Item => ({ kind: "user", id, text: `message ${id}` });

describe("useTranscriptScroll", () => {
  it("holds the same row through a prepend and new arrivals, then follows the latest page again", () => {
    function Chat({ items }: { items: Item[] }): React.ReactElement {
      const scrollRef = useRef<HTMLDivElement>(null);
      const [chatLayout] = useState(() =>
        createChatLayoutMotion(() => ({ transcript: scrollRef.current, surfaces: [] })),
      );
      const { visibleItems, firstNewId, onTranscriptScroll, onTranscriptWheel } =
        useTranscriptScroll({ items, scrollRef, chatLayout });
      return (
        <div
          ref={scrollRef}
          onScroll={onTranscriptScroll}
          onWheel={onTranscriptWheel}
          data-new={firstNewId}
        >
          {visibleItems.map((it) => (
            <p key={it.id}>{it.id}</p>
          ))}
        </div>
      );
    }
    const history = Array.from({ length: TURN_PAGE + 3 }, (_, i) => row(i + 1));
    const view = render(<Chat items={history} />);
    const chat = view.container.firstElementChild as HTMLElement;
    const anchor = chat.firstElementChild!;
    expect(anchor.textContent).toBe("4");
    Object.defineProperties(chat, { scrollHeight: { value: 2400 }, clientHeight: { value: 400 } });
    anchor.getBoundingClientRect = () =>
      new DOMRect(0, Array.from(chat.children).indexOf(anchor) * 100 - chat.scrollTop, 400, 100);
    chat.scrollTop = 100;
    fireEvent.wheel(chat, { deltaY: -100 });
    fireEvent.scroll(chat);
    expect(chat.firstElementChild?.textContent).toBe("1");
    expect(chat.scrollTop).toBe(400);
    expect(anchor.getBoundingClientRect().top).toBe(-100);
    view.rerender(<Chat items={[...history, row(101), row(102)]} />);
    expect(chat.dataset.new).toBe("101");
    expect(chat.children[3]).toBe(anchor);
    expect(chat.scrollTop).toBe(400);
    chat.scrollTop = 2000;
    fireEvent.scroll(chat);
    expect(chat.dataset.new).toBeUndefined();
    expect(chat.childElementCount).toBe(TURN_PAGE);
    expect(chat.lastElementChild?.textContent).toBe("102");
    view.unmount();
  });

  // Regression: opening a session loads its history in a transition. A send
  // before that commits re-applied the send on every urgent render, so `items`
  // was new each time, and the pinned-chat reset asked for another render:
  // "Maximum update depth exceeded", and the window went blank.
  it("survives a send while the opening history is still a pending transition", async () => {
    const set = createRef<(update: Item[] | ((prev: Item[]) => Item[])) => void>() as {
      current: ((update: Item[] | ((prev: Item[]) => Item[])) => void) | null;
    };
    function Chat(): React.ReactElement {
      const [items, setItems] = useState<Item[]>([]);
      set.current = setItems;
      const scrollRef = useRef<HTMLDivElement>(null);
      const [chatLayout] = useState(() =>
        createChatLayoutMotion(() => ({ transcript: scrollRef.current, surfaces: [] })),
      );
      const { visibleItems } = useTranscriptScroll({ items, scrollRef, chatLayout });
      return (
        <div ref={scrollRef}>
          {visibleItems.map((it) => (
            <p key={it.id}>{it.kind === "user" ? it.text : ""}</p>
          ))}
        </div>
      );
    }
    const view = render(<Chat />);
    await act(async () => {
      startTransition(() => set.current?.(Array.from({ length: 30 }, (_, i) => row(i + 1))));
      set.current?.((prev) => [...prev, row(100)]);
    });
    expect(view.getByText("message 100")).toBeTruthy();
    // The history landed too, with the send after it.
    expect(view.getByText("message 30")).toBeTruthy();
  });
});

it.each([true, false])(
  "jumps immediately with reduced motion or cancels on a newer wheel (reduced: %s)",
  (reduced) => {
    vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
    const items = Array.from({ length: 70 }, (_, i) => row(i + 1));
    function Chat() {
      const scrollRef = useRef<HTMLDivElement>(null);
      const [chatLayout] = useState(() =>
        createChatLayoutMotion(() => ({ transcript: scrollRef.current, surfaces: [] })),
      );
      const { visibleItems, jumpToPrompt, following, onTranscriptWheel } = useTranscriptScroll({
        items,
        scrollRef,
        chatLayout,
      });
      return (
        <>
          <button onClick={() => jumpToPrompt(4)}>Jump</button>
          <div
            ref={scrollRef}
            onWheel={onTranscriptWheel}
            data-follow={following}
            style={{ scrollPaddingTop: 40 }}
          >
            {visibleItems.map((it) => (
              <p
                key={it.id}
                data-prompt-id={it.id}
                ref={(el) => {
                  if (el) el.getBoundingClientRect = () => new DOMRect(0, 150, 100, 30);
                }}
              >
                {it.id}
              </p>
            ))}
          </div>
        </>
      );
    }
    const view = render(<Chat />);
    const chat = view.container.lastElementChild as HTMLElement;
    expect(view.queryByText("4")).toBeNull();
    const cancel = vi.fn();
    const animate = vi.fn(() => ({ cancel }) as unknown as Animation);
    chat.animate = animate;
    try {
      fireEvent.click(view.getByText("Jump"));
      if (reduced) {
        expect(animate).not.toHaveBeenCalled();
        expect(view.getByText("4")).toBeTruthy();
        expect(chat.scrollTop).toBe(102);
        expect(chat.dataset.follow).toBe("false");
      } else {
        fireEvent.wheel(chat, { deltaY: 80 });
        expect(cancel).toHaveBeenCalled();
        expect(view.queryByText("4")).toBeNull();
      }
    } finally {
      view.unmount();
      vi.unstubAllGlobals();
    }
  },
);
