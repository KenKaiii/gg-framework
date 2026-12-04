// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PixelBrand, PX, pixelWord } from "./PixelBrand";

afterEach(cleanup);

describe("pixelWord", () => {
  it("lays letters a pixel apart in five even rows", () => {
    expect(pixelWord("gi")).toEqual([".###.###", "#.....#.", "#.##..#.", "#..#..#.", ".###.###"]);
  });

  it.each(["GG Coder", "GG Chat", "GG Goals", "GG Motion"])("has every letter of %s", (name) => {
    const rows = pixelWord(name);
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(row).toHaveLength(rows[0]!.length);
    expect(rows.join("")).toMatch(/#/);
  });
});

describe("PixelBrand", () => {
  it("names the product for assistive tech and sizes the art to the word", () => {
    render(<PixelBrand name="GG Chat" />);
    expect(screen.getByText("GG Chat").className).toBe("sr-only");
    const art = document.querySelector<HTMLElement>(".pixel-brand-art");
    expect(art?.getAttribute("aria-hidden")).toBe("true");
    expect(art?.style.width).toBe(`${pixelWord("GG Chat")[0]!.length * PX}px`);
    expect(art?.style.height).toBe(`${5 * PX}px`);
  });
});
