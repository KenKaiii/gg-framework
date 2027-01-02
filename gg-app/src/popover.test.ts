import { describe, expect, it } from "vitest";
import { placePopover } from "./popover";

const VIEW = { width: 1200, height: 800 };
const KEY = { left: 1000, right: 1100, top: 700, bottom: 728 };
const PANEL = { width: 320, height: 300 };

describe("placePopover", () => {
  it("opens above the trigger when it fits, its end edge on the trigger's", () => {
    const place = placePopover(KEY, PANEL, VIEW, { side: "auto", align: "end" });
    expect(place.side).toBe("above");
    expect(place.left).toBe(1100 - 320);
    // bottom: viewport height minus the trigger's top, plus the gap
    expect(place.edge).toBe(800 - 700 + 8);
    expect(place.room).toBe(700 - 8 - 8);
    expect(place.originX).toBe(1050 - 780);
  });

  it("flips below when there's no room above and more below", () => {
    const top = { left: 1000, right: 1100, top: 40, bottom: 68 };
    const place = placePopover(top, PANEL, VIEW, { side: "auto", align: "end" });
    expect(place.side).toBe("below");
    expect(place.edge).toBe(68 + 8);
    expect(place.room).toBe(800 - 68 - 8 - 8);
  });

  it("stays above when neither side fits but above has more room", () => {
    const mid = { left: 100, right: 200, top: 500, bottom: 528 };
    const place = placePopover(mid, { width: 320, height: 900 }, VIEW, { side: "auto" });
    expect(place.side).toBe("above");
    expect(place.room).toBe(484);
  });

  it("keeps an explicit side even when the other has more room", () => {
    const top = { left: 1000, right: 1100, top: 40, bottom: 68 };
    expect(placePopover(top, PANEL, VIEW, { side: "above" }).side).toBe("above");
    expect(placePopover(top, PANEL, VIEW, { side: "above" }).room).toBe(120);
  });

  it("clamps into the viewport on both edges", () => {
    const left = { left: 2, right: 40, top: 700, bottom: 728 };
    expect(placePopover(left, PANEL, VIEW, { side: "auto", align: "end" }).left).toBe(8);
    const right = { left: 1150, right: 1199, top: 700, bottom: 728 };
    expect(placePopover(right, PANEL, VIEW, { side: "auto" }).left).toBe(1200 - 320 - 8);
  });

  it("keeps the width available for columns independent of the open menu and zoom", () => {
    const key = { ...KEY, left: 550, right: 630 };
    for (const width of [320, 568]) {
      const panel = { width, height: 300 };
      const place = placePopover(key, panel, VIEW, { side: "auto", zoom: 1.25 });
      expect(place.inlineRoom).toBe(512);
      const aligned = placePopover(
        key,
        { ...panel, width: Math.min(width, place.inlineRoom) },
        VIEW,
        { side: "auto", zoom: 1.25 },
      );
      expect(aligned.left).toBe(440);
    }
  });

  it("pins to the margin in a window narrower than the panel", () => {
    const narrow = { width: 300, height: 600 };
    const key = { left: 200, right: 290, top: 560, bottom: 588 };
    const place = placePopover(key, { width: 284, height: 200 }, narrow, {
      side: "auto",
      align: "end",
    });
    expect(place.left).toBe(8);
    expect(place.side).toBe("above");
  });
});

describe("placePopover under the app's CSS zoom", () => {
  // Rects and the window come in zoomed; the browser zooms the inline position again.
  for (const zoom of [0.8, 1.25, 1.5]) {
    it(`keeps the panel on its trigger and inside the window at ${zoom * 100}%`, () => {
      const place = placePopover(KEY, PANEL, VIEW, { side: "auto", align: "end", zoom });
      expect(place.side).toBe("above");
      expect(place.left * zoom + PANEL.width * zoom).toBeCloseTo(KEY.right);
      expect(VIEW.height - place.edge * zoom).toBeCloseTo(KEY.top - 8 * zoom);
      expect(place.left * zoom).toBeGreaterThanOrEqual(0);
    });

    it(`clamps to the window's right edge at ${zoom * 100}%`, () => {
      const right = { left: 1150, right: 1199, top: 700, bottom: 728 };
      const place = placePopover(right, PANEL, VIEW, { side: "auto", zoom });
      expect((place.left + PANEL.width) * zoom).toBeCloseTo(VIEW.width - 8 * zoom);
    });
  }
});
