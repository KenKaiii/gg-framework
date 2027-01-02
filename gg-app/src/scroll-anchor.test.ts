// @vitest-environment jsdom
import { describe, expect, it, onTestFinished } from "vitest";
import { captureAnchor, createReaderPlace, restoreAnchor } from "./scroll-anchor";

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

  // Regression: each frame of a sidebar slide read the place again, so small errors added up.
  it("goes back to the same place after many reflows, until the reader scrolls", () => {
    const scroller = document.createElement("div");
    let scrolled = 0;
    Object.defineProperty(scroller, "scrollTop", {
      get: () => scrolled,
      // Whole pixels only, as WebKit keeps it.
      set: (v: number) => {
        scrolled = Math.trunc(v);
      },
    });
    document.body.appendChild(scroller);
    const row = scroller.appendChild(document.createElement("div"));
    let above = 500;
    scroller.getBoundingClientRect = () => rectAt(0, 400);
    row.getBoundingClientRect = () => rectAt(above - scrolled, 100);
    scrolled = 450;
    const place = createReaderPlace(scroller);
    for (let i = 1; i <= 40; i++) {
      above = 500 + i * 1.7;
      place.hold();
      place.remember();
    }
    expect(row.getBoundingClientRect().top).toBeCloseTo(50, -1);
    above = 500;
    place.hold();
    expect(scrolled).toBe(450);

    scrolled = 480;
    place.remember();
    above = 520;
    place.hold();
    expect(scrolled).toBe(500);
  });
});

function tallReply() {
  const doc = document;
  const scroller = doc.body.appendChild(doc.createElement("div"));
  const { createRange, elementFromPoint, caretPositionFromPoint } = doc;
  onTestFinished(() => {
    scroller.remove();
    Object.assign(doc, { createRange, elementFromPoint, caretPositionFromPoint });
  });
  scroller.style.scrollPaddingTop = "48px";
  scroller.getBoundingClientRect = () => rectAt(0, 500);
  const row = scroller.appendChild(doc.createElement("div"));
  row.getBoundingClientRect = () => rectAt(-600 - scroller.scrollTop, 1400);
  return { scroller, row, doc };
}

it("holds the same character within one tall reply, not the row's offscreen top", () => {
  const { doc, row, scroller } = tallReply();
  const p = row.appendChild(doc.createElement("p"));
  const text = p.appendChild(doc.createTextNode("a long response"));
  doc.elementFromPoint = () => p;
  doc.caretPositionFromPoint = () => ({ offsetNode: text, offset: 7, getClientRect: () => null });
  let line = 72;
  const create = doc.createRange.bind(doc);
  doc.createRange = () => {
    const range = create();
    range.getBoundingClientRect = () => rectAt(line - scroller.scrollTop, 20);
    return range;
  };
  const place = createReaderPlace(scroller);
  line += 160;
  expect(place.hold()).toBe(true);
  expect(scroller.scrollTop).toBe(160);
  line -= 160;
  place.hold();
  expect(scroller.scrollTop).toBe(0);
});

it("holds the same part of an image when it scales and the text above wraps", () => {
  const { doc, row, scroller } = tallReply();
  const image = row.appendChild(doc.createElement("img"));
  doc.elementFromPoint = () => image;
  let top = -20;
  let height = 400;
  image.getBoundingClientRect = () => rectAt(top - scroller.scrollTop, height);
  const place = createReaderPlace(scroller);
  top += 130;
  height = 200;
  place.hold();
  expect(scroller.scrollTop).toBe(80);
  image.remove();
  place.hold();
  expect(scroller.scrollTop).toBe(0);
});

it("holds the next image when the reading point lands in the margin above it", () => {
  const { doc, row, scroller } = tallReply();
  const wrapper = row.appendChild(doc.createElement("div"));
  wrapper.getBoundingClientRect = row.getBoundingClientRect;
  const image = wrapper.appendChild(doc.createElement("img"));
  let top = 96;
  image.getBoundingClientRect = () => rectAt(top - scroller.scrollTop, 280);
  doc.elementFromPoint = (_, y) => (y < top ? wrapper : image);
  const place = createReaderPlace(scroller);
  top += 153;
  place.hold();
  expect(image.getBoundingClientRect().top).toBe(96);
});

it("anchors the next turn in a gap instead of the offscreen start of the last reply", () => {
  const { doc, row, scroller } = tallReply();
  const next = scroller.appendChild(doc.createElement("div"));
  let bottom = 64;
  row.getBoundingClientRect = () => rectAt(-600 - scroller.scrollTop, 600 + bottom);
  next.getBoundingClientRect = () => rectAt(bottom + 32 - scroller.scrollTop, 40);
  doc.elementFromPoint = () => scroller;
  const place = createReaderPlace(scroller);
  bottom += 300;
  place.hold();
  expect(next.getBoundingClientRect().top).toBe(96);
});
