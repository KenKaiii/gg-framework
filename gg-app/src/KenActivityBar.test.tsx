// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KenActivityBar } from "./KenActivityBar";
import { theme } from "./theme";

const baseProps = {
  runStartTs: null,
  tokens: 1234,
};

describe("KenActivityBar", () => {
  it("leads with the working ring and shimmers in Ken's existing color", () => {
    const { container } = render(<KenActivityBar {...baseProps} />);
    const well = container.querySelector<HTMLElement>(".g");
    expect(well?.dataset.status).toBe("run");
    expect(well?.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    const label = screen.getByText("Ken is thinking…");
    expect(label.classList.contains("shimmer-text")).toBe(true);
    expect(label.style.getPropertyValue("--shimmer-base")).toBe(theme.ken);
  });

  it("matches the main bar's running row, with Stop left to the composer's send key", () => {
    const { container } = render(<KenActivityBar {...baseProps} />);
    expect(container.querySelector(".task-activity > .statusrow.running")).toBeTruthy();
    expect(screen.getByTitle("Output tokens").textContent).toBe("1,234 tok");
    expect(screen.queryByRole("button", { name: /cancel/i })).toBeNull();
  });
});
