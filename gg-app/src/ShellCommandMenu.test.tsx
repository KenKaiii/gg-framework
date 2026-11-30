// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ShellSuggestion } from "./agent";
import { ShellCommandMenu } from "./ShellCommandMenu";

afterEach(cleanup);

const SUGGESTIONS: ShellSuggestion[] = [
  { command: "git status", count: 4 },
  { command: "git log --oneline -10", count: 0, source: "git" },
];

describe("ShellCommandMenu", () => {
  it("lists commands under an accessible name, with no visible title", () => {
    const { container } = render(
      <ShellCommandMenu
        suggestions={SUGGESTIONS}
        activeIndex={0}
        trusted={false}
        onRevokeTrust={vi.fn()}
        onSelect={vi.fn()}
        onHover={vi.fn()}
      />,
    );
    expect(screen.getByRole("group", { name: "Shell commands" })).toBeTruthy();
    expect(container.querySelector(".slash-menu-title")).toBeNull();
    expect(screen.getByText("git status")).toBeTruthy();
  });
});
