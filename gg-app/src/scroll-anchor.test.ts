// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { captureAnchor, restoreAnchor } from "./scroll-anchor";

function rectAt(top: number, height: number): DOMRect {
  return {
    top,
    bottom: top + height,
    height,
    left: 0,
    right: 0,
    width: 0,
    x: 0,
    y: top,
    toJSON: () => ({}),
  };
}

describe("scroll anchor", () => {
  it("keeps the first visible row where it was after the text reflows", () => {
    const scroller = document.createElement("div");
    let scrolled = 0;
    Object.defineProperty(scroller, "scrollTop", {
      get: () => scrolled,
      set: (v: number) => {
        scrolled = v;
      },
    });
    document.body.appendChild(scroller);
    const rows = [0, 1, 2].map(() => scroller.appendChild(document.createElement("div")));
    let shift = 0;
    scroller.getBoundingClientRect = () => rectAt(0, 400);
    rows.forEach((row, i) => {
      row.getBoundingClientRect = () => rectAt(i * 100 - 150 + shift - scroller.scrollTop, 100);
    });
    scroller.scrollTop = 0;
    const anchor = captureAnchor(scroller);
    expect(anchor?.el).toBe(rows[1]);
    // A narrower window wraps the rows above: the row moves down 40px.
    shift = 40;
    expect(restoreAnchor(scroller, anchor)).toBe(true);
    expect(scroller.scrollTop).toBe(40);
  });
});
