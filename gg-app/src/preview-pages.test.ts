import { describe, expect, it } from "vitest";
import type { LivePreviewPage } from "./agent";
import {
  filePathsIn,
  fitScale,
  groupPages,
  isWriteTool,
  pageForUrl,
  pagesForFile,
  routeOf,
  thumbSize,
  VIEWPORTS,
} from "./preview-pages";

const page = (route: string, group: string, file = `app${route}/page.tsx`): LivePreviewPage => ({
  route,
  name: route,
  group,
  file,
});

const PAGES = [
  page("/", "", "app/page.tsx"),
  page("/about", "About"),
  page("/checkout/done", "Checkout"),
  page("/checkout/payment", "Checkout"),
];

describe("preview pages", () => {
  it("groups pages, folding groups of one into a leading Pages group", () => {
    expect(groupPages(PAGES).map((g) => [g.label, g.pages.map((p) => p.route)])).toEqual([
      ["Pages", ["/", "/about"]],
      ["Checkout", ["/checkout/done", "/checkout/payment"]],
    ]);
    expect(groupPages([])).toEqual([]);
  });

  it("matches a file the agent writes to the pages it renders", () => {
    expect(pagesForFile(PAGES, "/work/shop/app/about/page.tsx", "/work/shop")).toEqual([PAGES[1]]);
    expect(pagesForFile(PAGES, "app/page.tsx", "/work/shop")).toEqual([PAGES[0]]);
    expect(pagesForFile(PAGES, "C:\\work\\shop\\app\\page.tsx", "C:\\work\\shop\\")).toEqual([
      PAGES[0],
    ]);
    expect(pagesForFile(PAGES, "/elsewhere/app/page.tsx", "/work/shop")).toEqual([]);
  });

  it("reads file paths out of write and edit arguments", () => {
    expect(filePathsIn({ file_path: "a.tsx", content: "" })).toEqual(["a.tsx"]);
    expect(
      filePathsIn({ edits: [{ file_path: "b.tsx", edits: [] }, { file_path: "c.tsx" }] }),
    ).toEqual(["b.tsx", "c.tsx"]);
    expect(filePathsIn(null)).toEqual([]);
    expect(isWriteTool("edit")).toBe(true);
    expect(isWriteTool("MultiEdit")).toBe(true);
    expect(isWriteTool("read")).toBe(false);
  });

  it("fits a page into the stage without upscaling, and sizes thumbnails", () => {
    expect(fitScale({ width: 672, height: 1000 }, VIEWPORTS.desktop)).toBeCloseTo(0.5);
    expect(fitScale({ width: 4000, height: 4000 }, VIEWPORTS.phone)).toBe(1);
    expect(fitScale({ width: 0, height: 0 }, VIEWPORTS.phone)).toBe(0.05);
    expect(thumbSize(VIEWPORTS.desktop, false)).toEqual({ width: 102, height: 64, scale: 0.08 });
    expect(thumbSize(VIEWPORTS.phone, true).height).toBe(64);
  });

  it("finds the listed page for a framed address", () => {
    expect(pageForUrl(PAGES, "http://localhost:4100/about/?x=1")).toBe(PAGES[1]);
    expect(pageForUrl(PAGES, "http://localhost:4100/")).toBe(PAGES[0]);
    expect(pageForUrl(PAGES, "http://localhost:4100/nope")).toBeNull();
    expect(routeOf("http://localhost:4100/cart?state=empty")).toBe("/cart?state=empty");
  });
});

describe("picked element chip", () => {
  it("labels the element and points at the dev server, not the proxy", async () => {
    const { pickedLabel, devUrlFor } = await import("./preview-pages");
    expect(pickedLabel({ tag: "button", text: " Pay  $48 " })).toBe("<button> Pay $48");
    expect(pickedLabel({ tag: "img", text: "" })).toBe("<img>");
    expect(devUrlFor("http://localhost:4100/cart?x=1#top", "http://localhost:5173/")).toBe(
      "http://localhost:5173/cart?x=1#top",
    );
    expect(devUrlFor("not a url", "http://localhost:5173/")).toBe("not a url");
  });
});

describe("preview zoom steps", () => {
  it("steps to round numbers from anywhere, within the limits", async () => {
    const { stepZoom, clampZoom } = await import("./preview-pages");
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.9);
    expect(stepZoom(0.62, 1)).toBe(0.67);
    expect(stepZoom(0.62, -1)).toBe(0.5);
    expect(stepZoom(3, 1)).toBe(3);
    expect(stepZoom(0.1, -1)).toBe(0.1);
    expect(clampZoom(9)).toBe(3);
    expect(clampZoom(0.01)).toBe(0.1);
  });
});
