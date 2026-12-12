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
});

describe("HomeView", () => {
  it("hides the suggestions when there's nothing to suggest", () => {
    render(<HomeView critters={["fox", "owl"]} cards={[]} />);
    expect(screen.queryByRole("list", { name: "Suggestions" })).toBeNull();
    expect(document.querySelectorAll(".hero .perch")).toHaveLength(2);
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
