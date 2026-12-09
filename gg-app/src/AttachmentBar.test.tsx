// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PickedElementBar } from "./AttachmentBar";

afterEach(cleanup);

describe("PickedElementBar", () => {
  // Regression: a new pick entered beside the old chip while that one folded
  // away, so the new chip slid in from the right.
  it("replaces the chip in place and pops the new one in, like an added attachment", () => {
    const noop = (): void => {};
    const { rerender } = render(
      <PickedElementBar picked={{ label: "<span>", title: "a" }} onRemove={noop} />,
    );
    const first = document.querySelector(".attach-chip");
    rerender(<PickedElementBar picked={{ label: "<h1>", title: "b" }} onRemove={noop} />);
    const chips = document.querySelectorAll(".attach-chip");
    expect(chips).toHaveLength(1);
    expect(chips[0].classList.contains("leaving")).toBe(false);
    expect(chips[0].textContent).toContain("<h1>");
    // A fresh element, so the attachment chips' pop-in (ggchipin) plays again.
    expect(chips[0]).not.toBe(first);
  });
});
