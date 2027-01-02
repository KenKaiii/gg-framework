// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Icon } from "./Icon";
import { ICON_GRID, ICONS } from "./icons";

afterEach(cleanup);

/** Every source file next to this test, as text (tests excluded). */
const sources = Object.entries(
  import.meta.glob<string>(["./*.{ts,tsx}", "!./*.test.{ts,tsx}"], {
    query: "?raw",
    import: "default",
    eager: true,
  }),
);

describe("ICONS", () => {
  it.each(Object.entries(ICONS))("%s is a currentColor body", (_, body) => {
    expect(body).toMatch(/^<(path|g|circle|rect)\b/);
    for (const [, colour] of body.matchAll(/(?:fill|stroke)="([^"]+)"/g))
      expect(["currentColor", "none"]).toContain(colour);
  });

  // Typed tables are checked by tsc; this catches names that reach an icon through a string table.
  it("has a glyph for every icon name the app uses", () => {
    const names = new Set<string>();
    for (const [, src] of sources) {
      for (const [, n] of src.matchAll(/<Icon\s+name="([^"]+)"/g)) names.add(n!);
      if (!src.includes("IconName")) continue;
      for (const [, n] of src.matchAll(/\bicon:\s*"([^"]+)"/g)) names.add(n!);
      for (const [, n] of src.matchAll(/\[\s*"[^"]+",\s*"([^"]+)",\s*"[^"]+"\s*\]/g)) names.add(n!);
    }
    expect(names.size).toBeGreaterThan(40);
    const missing = [...names].filter((n) => !(n in ICONS));
    expect(missing).toEqual([]);
  });

  it("leaves no pixel icon behind", () => {
    const stale = sources.filter(([, src]) => /\bPixel(Icon|Check|Cross)\b/.test(src));
    expect(stale.map(([f]) => f)).toEqual([]);
  });
});

describe("Icon", () => {
  it("draws a named, decorative glyph at 14px by default", () => {
    const { container } = render(<Icon name="check" />);
    const svg = container.querySelector("svg.ui-icon");
    expect(svg?.getAttribute("data-icon")).toBe("check");
    expect(svg?.getAttribute("width")).toBe("14");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.getAttribute("viewBox")).toBe(`0 0 ${ICON_GRID} ${ICON_GRID}`);
    expect(svg?.querySelector("path")?.getAttribute("fill")).toBe("currentColor");
  });
});
