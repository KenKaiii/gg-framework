// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { createRef, startTransition, useRef, useState } from "react";
import { describe, expect, it } from "vitest";
import { createChatLayoutMotion } from "./chat-layout-motion";
import type { Item } from "./transcript-item";
import { useTranscriptScroll } from "./useTranscriptScroll";

const row = (id: number): Item => ({ kind: "user", id, text: `message ${id}` });

describe("useTranscriptScroll", () => {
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
