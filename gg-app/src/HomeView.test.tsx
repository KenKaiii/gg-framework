// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeView } from "./HomeView";

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("HomeView", () => {
  it("hides the suggestions when there's nothing to suggest", () => {
    render(<HomeView critters={["fox", "owl"]} cards={[]} />);
    expect(screen.queryByRole("list", { name: "Suggestions" })).toBeNull();
    expect(document.querySelectorAll(".hero .perch")).toHaveLength(2);
  });

  it("keeps suggestions mounted but inert until both the draft and the cards fit", () => {
    const observers = new Map<Element, () => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private resize: () => void) {}
        observe(el: Element) {
          observers.set(el, this.resize);
        }
        disconnect() {
          for (const [el, fn] of observers) if (fn === this.resize) observers.delete(el);
        }
      },
    );
    const page = (full: boolean) => (
      <HomeView
        critters={[]}
        composerFull={full}
        cards={[{ id: "issues", icon: "issue", text: "Triage issues", onPick: vi.fn() }]}
      />
    );
    const { container, rerender, unmount } = render(page(false));
    const home = container.querySelector<HTMLElement>(".home2")!;
    const hero = home.querySelector(".hero")!;
    const button = screen.getByRole("button", { name: "Triage issues" });
    const row = button.closest<HTMLElement>(".bottom")!;
    Object.defineProperty(home, "clientHeight", { value: 700 });
    Object.defineProperty(hero, "offsetHeight", { value: 400 });
    Object.defineProperty(hero.querySelector(".hero-text"), "offsetHeight", { value: 90 });
    Object.defineProperty(row, "offsetHeight", { value: 100 });
    home.style.paddingBottom = "90px";
    observers.get(home)!();
    expect(row.style.getPropertyValue("--sugg-gap")).toBe("110px");
    rerender(page(true));
    expect(row.hasAttribute("inert")).toBe(true);
    home.style.paddingBottom = "340px";
    observers.get(home)!();
    expect(home.hasAttribute("data-tight")).toBe(true);
    expect(home.hasAttribute("data-crowded")).toBe(false);
    expect(row.style.getPropertyValue("--sugg-gap")).toBe("110px");
    home.style.paddingBottom = "420px";
    observers.get(home)!();
    expect(home.hasAttribute("data-crowded")).toBe(true);
    home.style.paddingBottom = "250px";
    rerender(page(false));
    expect(home.hasAttribute("data-tight")).toBe(false);
    expect(row.hasAttribute("inert")).toBe(true);
    home.style.paddingBottom = "90px";
    observers.get(home)!();
    expect(row.hasAttribute("inert")).toBe(false);
    expect(screen.getByRole("button", { name: "Triage issues" })).toBe(button);
    unmount();
    expect(observers.has(home)).toBe(false);
  });

  it("picks a suggestion", () => {
    const onPick = vi.fn();
    render(
      <HomeView
        critters={[]}
        cards={[
          { id: "commit", icon: "diff", text: "Review and commit the 4 changed files.", onPick },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Review and commit the 4 changed files." }));
    expect(onPick).toHaveBeenCalledOnce();
  });
});
