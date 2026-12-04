// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SendGlyph } from "./SendGlyph";

afterEach(cleanup);

describe("SendGlyph", () => {
  it("draws the arrow and the stop square a pixel at a time", () => {
    const { container } = render(<SendGlyph sendCount={0} />);
    expect(container.querySelectorAll(".sk-arrow rect")).toHaveLength(13);
    expect(container.querySelectorAll(".sk-stop rect")).toHaveLength(25);
    expect(container.querySelector(".sk-clip")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("launches only on sends after it mounted, once per send", () => {
    const { container, rerender } = render(<SendGlyph sendCount={4} />);
    expect(container.querySelector(".sk-fly")).toBeNull();
    expect(container.querySelector(".sk-arrow[data-rise]")).toBeNull();
    rerender(<SendGlyph sendCount={5} />);
    const first = container.querySelector(".sk-fly");
    expect(first?.querySelectorAll(".sk-ghost")).toHaveLength(3);
    expect(container.querySelector(".sk-arrow[data-rise]")).toBeTruthy();
    rerender(<SendGlyph sendCount={6} />);
    // A fresh node, so the flight plays again.
    expect(container.querySelector(".sk-fly")).not.toBe(first);
  });
});
