// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HomeSuggestions, HomeView } from "./HomeView";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("HomeView", () => {
  it("keeps the first action and an accessible heading, without the old hero or empty cards", () => {
    const { container } = render(
      <HomeView heading="New session">
        <button type="button">Open a project</button>
        <HomeSuggestions cards={[]} />
      </HomeView>,
    );
    expect(screen.queryByRole("list", { name: "Suggestions" })).toBeNull();
    expect(screen.getByRole("heading", { name: "New session" }).className).toBe("sr-only");
    expect(screen.getByRole("button", { name: "Open a project" })).toBeTruthy();
    expect(container.querySelector(".hero, .yaa")).toBeNull();
    expect(container.querySelector(".session-dunes")).toBeNull();
  });

  it("keeps a greeting through refreshes and varies it on new visits", () => {
    const page = (label: string) => (
      <HomeView greeting="code" heading="New session">
        <button>{label}</button>
      </HomeView>
    );
    const seen = new Set<string>();
    for (let i = 0; i < 11; i++) {
      const { container, rerender, unmount } = render(page("Open"));
      const greeting = () => container.querySelector(".start-greeting")?.textContent;
      const first = greeting();
      expect(first).toBeTruthy();
      seen.add(first!);
      rerender(page("Choose folder"));
      expect(greeting()).toBe(first);
      unmount();
    }
    expect(seen.size).toBe(11);
  });

  it("keeps suggestions mounted but inert until the draft fits again", () => {
    const cards = [
      { id: "issues", icon: "issue", text: "Triage issues", onPick: vi.fn() },
    ] as const;
    const { rerender } = render(<HomeSuggestions cards={cards} />);
    const button = screen.getByRole("button", { name: "Triage issues" });
    const row = button.closest(".bottom")!;
    expect(row.hasAttribute("inert")).toBe(false);
    rerender(<HomeSuggestions cards={cards} composerFull />);
    expect(row.hasAttribute("inert")).toBe(true);
    expect(button.isConnected).toBe(true);
    rerender(<HomeSuggestions cards={cards} />);
    expect(row.hasAttribute("inert")).toBe(false);
    expect(screen.getByRole("button", { name: "Triage issues" })).toBe(button);
  });

  it("picks a suggestion", () => {
    const onPick = vi.fn();
    render(
      <HomeSuggestions
        cards={[
          { id: "commit", icon: "diff", text: "Review and commit the 4 changed files.", onPick },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Review and commit the 4 changed files." }));
    expect(onPick).toHaveBeenCalledOnce();
  });
});
