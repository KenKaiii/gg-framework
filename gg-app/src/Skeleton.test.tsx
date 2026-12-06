// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ListSkeleton, RowsSkeleton, TranscriptSkeleton } from "./Skeleton";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("loaders", () => {
  it("hold the list's space with nothing drawn, and say what's loading", () => {
    const { container } = render(<RowsSkeleton rows={3} label="Reading git status…" />);
    expect(container.querySelectorAll(".rows-skeleton .skeleton-row")).toHaveLength(3);
    expect(container.querySelector(".rows-skeleton")?.getAttribute("aria-hidden")).toBe("true");
    // No ASCII glyphs: the rows only keep the space.
    expect(container.querySelector(".rows-skeleton")?.textContent?.trim()).toBe("");
    const status = container.querySelector('[role="status"]');
    expect(status?.textContent).toBe("Reading git status…");
    expect(status?.classList.contains("sr-only")).toBe(true);
  });

  it("show no words while waiting: what's loading is for assistive tech only", () => {
    const list = render(<ListSkeleton rows={2} />);
    expect(list.container.querySelectorAll(".skeleton-item")).toHaveLength(2);
    expect(list.container.querySelector('[role="status"]')?.textContent).toBe("Loading…");
    const chat = render(<TranscriptSkeleton />);
    expect(chat.container.querySelector(".sr-only")?.textContent).toBe("Loading the conversation…");
  });

  it("fade in what replaces them, in order, when they leave", async () => {
    const animate = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "animate", {
      configurable: true,
      value: animate,
    });
    let finish!: () => void;
    function Panel(): React.ReactElement {
      const [loaded, setLoaded] = useState(false);
      finish = () => setLoaded(true);
      return (
        <div className="panel">
          <h2>Models</h2>
          {loaded ? (
            <ul>
              <li>One</li>
              <li>Two</li>
            </ul>
          ) : (
            <RowsSkeleton rows={2} />
          )}
        </div>
      );
    }
    render(<Panel />);
    expect(animate).not.toHaveBeenCalled();
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    // The list's rows arrive one after the other; the heading that was there stays put.
    const targets = animate.mock.contexts.map((el) => (el as HTMLElement).textContent);
    expect(targets).toEqual(["One", "Two"]);
    const delays = animate.mock.calls.map((call) => (call[1] as KeyframeAnimationOptions).delay);
    expect(delays).toEqual([0, 20]);
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  });
});
