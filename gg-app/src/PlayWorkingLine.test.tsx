// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./studio-ticker", () => ({
  subscribeTick: () => () => {},
  studioMotionAllowed: () => false,
}));

import type { PlayFace } from "./play-skin";
import { PLAY_DONE_BEAT_MS, PlayWorkingLine } from "./PlayWorkingLine";
import type { Item } from "./transcript-item";
import { WORKING_LEAVE_MS } from "./WorkingLine";

const face: PlayFace = {
  name: "Capitano",
  critter: { body: "round", ears: "cat", eyes: "normal", tint: "sky" },
};
const user: Item = { kind: "user", id: 1, text: "fix it" } as Item;
const reading: Item = {
  kind: "tools",
  id: 2,
  tools: [{ toolCallId: "a", name: "read", args: { file_path: "/r/App.tsx" }, status: "running" }],
};
const text = (el: Element | null): string => el?.textContent ?? "";

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("PlayWorkingLine", () => {
  it("shows the critter, its name, what it is doing and the time so far", () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const { container } = render(
      <PlayWorkingLine active face={face} items={[user, reading]} startedAt={88_000} />,
    );
    expect(container.querySelector(".activity-critter")?.getAttribute("data-activity")).toBe(
      "reading",
    );
    expect(text(container.querySelector(".play-working-name"))).toBe("Capitano");
    expect(text(container.querySelector(".play-working-text"))).toBe("Reading App.tsx");
    expect(container.querySelector(".play-working-parts")?.getAttribute("title")).toBe(
      "Reading App.tsx",
    );
    expect(text(container.querySelector(".working-time"))).toBe("12s");
    expect(screen.getByRole("status").textContent).toBe("Capitano is working");
    act(() => {
      vi.advanceTimersByTime(2_000);
    });
    expect(text(container.querySelector(".working-time"))).toBe("14s");
  });

  it("needs you while a question waits", () => {
    const { container } = render(
      <PlayWorkingLine active face={face} items={[user]} startedAt={null} state="waiting" />,
    );
    expect(text(container.querySelector(".play-working-text"))).toBe("Needs you");
    expect(screen.getByRole("status").textContent).toBe("Capitano is waiting for your answer");
  });

  it("holds a done beat after the turn, then leaves", () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    const reply: Item = { kind: "assistant", id: 3, text: "Fixed." } as Item;
    const { container, rerender } = render(
      <PlayWorkingLine active face={face} items={[user, reading]} startedAt={90_000} />,
    );
    rerender(
      <PlayWorkingLine
        active={false}
        face={face}
        items={[user, reading, reply]}
        startedAt={null}
      />,
    );
    expect(text(container.querySelector(".play-working-text"))).toBe("Done");
    expect(container.querySelector(".activity-critter")?.getAttribute("data-activity")).toBe(
      "done",
    );
    expect(text(container.querySelector(".working-time"))).toBe("10s");
    expect(screen.getByRole("status").textContent).toBe("Capitano is done");
    act(() => {
      vi.advanceTimersByTime(PLAY_DONE_BEAT_MS);
    });
    expect(container.querySelector(".play-working-line")?.hasAttribute("data-leaving")).toBe(true);
    act(() => {
      vi.advanceTimersByTime(WORKING_LEAVE_MS);
    });
    expect(container.querySelector(".play-working-line")).toBeNull();
    expect(container.querySelector(".turn-lane")).not.toBeNull();
  });

  it("shows failed when the turn ended on an error", () => {
    const error = { kind: "error", id: 3, headline: "Provider error" } as unknown as Item;
    const { container, rerender } = render(
      <PlayWorkingLine active face={face} items={[user]} startedAt={null} />,
    );
    rerender(<PlayWorkingLine active={false} face={face} items={[user, error]} startedAt={null} />);
    expect(text(container.querySelector(".play-working-text"))).toBe("Stopped on an error");
    expect(screen.getByRole("status").textContent).toBe("Capitano stopped on an error");
  });

  it("shows nothing when no turn ran", () => {
    const { container } = render(
      <PlayWorkingLine active={false} face={face} items={[user]} startedAt={null} />,
    );
    expect(container.querySelector(".play-working-line")).toBeNull();
  });
});
