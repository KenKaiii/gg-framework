// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const ticks = vi.hoisted(() => new Set<(s: number) => void>());
vi.mock("./studio-ticker", () => ({
  subscribeTick: (tick: (s: number) => void) => {
    ticks.add(tick);
    return () => ticks.delete(tick);
  },
}));

import { ListSkeleton, RowsSkeleton, TranscriptSkeleton } from "./Skeleton";

afterEach(() => {
  cleanup();
  ticks.clear();
});

const GLYPHS = /^[·:\-=+*░▒]+$/;

describe("ASCII skeletons", () => {
  it("draws each line in faint ASCII glyphs that re-roll as it decodes", () => {
    const { container } = render(<ListSkeleton rows={2} />);
    const lines = Array.from(container.querySelectorAll<HTMLElement>(".skeleton"));
    expect(lines).toHaveLength(8);
    for (const el of lines) expect(el.textContent).toMatch(GLYPHS);
    const before = lines.map((el) => el.textContent).join("|");
    for (let i = 0; i < 5; i++) for (const tick of ticks) tick(i);
    expect(lines.map((el) => el.textContent).join("|")).not.toBe(before);
    for (const el of lines) expect(el.textContent).toMatch(GLYPHS);
  });

  it("is shaped like the conversation, held back past a usual switch, and holds still", () => {
    const { container } = render(<TranscriptSkeleton />);
    const turns = Array.from(container.querySelectorAll<HTMLElement>(".skeleton-turn"));
    expect(turns).toHaveLength(5);
    expect(container.querySelectorAll(".skeleton-user .skeleton")).toHaveLength(5);
    const delays = new Set(turns.map((t) => parseInt(t.style.animationDelay)));
    expect([...delays]).toEqual([700]);
    // Its glyphs don't re-roll: no clock at all.
    expect(ticks.size).toBe(0);
  });
});

describe("RowsSkeleton", () => {
  it("draws one-line rows in a deck row's shape, and says what's loading", () => {
    const { container } = render(<RowsSkeleton rows={3} label="Reading git status…" />);
    const rows = container.querySelectorAll(".rows-skeleton .skeleton-row");
    expect(rows).toHaveLength(3);
    expect(rows[0]?.querySelector(".skeleton-lead")).not.toBeNull();
    expect(rows[0]?.querySelector(".skeleton-trail")).not.toBeNull();
    expect(container.querySelector(".rows-skeleton")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Reading git status…");
  });

  it("leaves out the mark and the value when the list has none", () => {
    const { container } = render(<RowsSkeleton rows={2} lead={false} trail={false} />);
    expect(container.querySelector(".skeleton-lead")).toBeNull();
    expect(container.querySelector(".skeleton-trail")).toBeNull();
  });
});
