// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeView } from "./HomeView";
import { paradeOf } from "./CritterParade";
import { pixelText, PIXEL_MARKS } from "./PixelMark";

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
    render(<HomeView walkers={paradeOf(["fox", "owl"])} cards={[]} />);
    expect(screen.queryByRole("list", { name: "Suggestions" })).toBeNull();
    expect(document.querySelectorAll(".walker")).toHaveLength(2);
  });

  it("picks a suggestion", () => {
    const onPick = vi.fn();
    render(
      <HomeView
        walkers={[]}
        cards={[
          { id: "commit", icon: "diff", text: "Review and commit the 4 changed files.", onPick },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Review and commit the 4 changed files." }));
    expect(onPick).toHaveBeenCalledOnce();
  });
});

describe("pixelText", () => {
  it("draws two pixel rows per text row in half blocks", () => {
    expect(pixelText(["#.", "##"])).toBe("█▄");
    expect(pixelText(PIXEL_MARKS.shield).split("\n")).toHaveLength(5);
  });
});
