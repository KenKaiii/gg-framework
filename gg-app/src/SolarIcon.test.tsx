// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SolarIcon } from "./SolarIcon";
import { SOLAR_ICONS } from "./solar-icons";

afterEach(cleanup);

/** Every source file next to this test, as text (tests excluded). */
const sources = Object.entries(
  import.meta.glob<string>(["./*.{ts,tsx}", "!./*.test.{ts,tsx}"], {
    query: "?raw",
    import: "default",
    eager: true,
  }),
);

describe("SOLAR_ICONS", () => {
  it.each(Object.entries(SOLAR_ICONS))("%s is a currentColor body on the 24 grid", (_, body) => {
    expect(body).toMatch(/^<(path|g|circle|rect)\b/);
    for (const [, colour] of body.matchAll(/(?:fill|stroke)="([^"]+)"/g))
      expect(["currentColor", "none"]).toContain(colour);
  });

  // Typed tables are checked by tsc; this catches names that reach an icon through a string table.
  it("has a glyph for every icon name the app uses", () => {
    const names = new Set<string>();
    for (const [, src] of sources) {
      for (const [, n] of src.matchAll(/<SolarIcon\s+name="([^"]+)"/g)) names.add(n!);
      if (!src.includes("SolarIconName")) continue;
      for (const [, n] of src.matchAll(/\bicon:\s*"([^"]+)"/g)) names.add(n!);
      for (const [, n] of src.matchAll(/\[\s*"[^"]+",\s*"([^"]+)",\s*"[^"]+"\s*\]/g)) names.add(n!);
    }
    expect(names.size).toBeGreaterThan(40);
    const missing = [...names].filter((n) => !(n in SOLAR_ICONS));
    expect(missing).toEqual([]);
  });

  it("leaves no pixel icon behind", () => {
    const stale = sources.filter(([, src]) => /\bPixel(Icon|Check|Cross)\b/.test(src));
    expect(stale.map(([f]) => f)).toEqual([]);
  });
});

describe("SolarIcon", () => {
  it("draws a named, decorative glyph at 14px by default", () => {
    const { container } = render(<SolarIcon name="check" />);
    const svg = container.querySelector("svg.solar");
    expect(svg?.getAttribute("data-icon")).toBe("check");
    expect(svg?.getAttribute("width")).toBe("14");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.querySelector("path")?.getAttribute("d")).toBe("M5 13L9 17L19 7");
  });
});
