// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PixelBrand, PX, pixelWord } from "./PixelBrand";

afterEach(cleanup);

describe("pixelWord", () => {
  it("lays letters a pixel apart in five even rows", () => {
    expect(pixelWord("gi")).toEqual([".###.###", "#.....#.", "#.##..#.", "#..#..#.", ".###.###"]);
  });

  it.each(["GG Coder", "GG Chat", "GG Goals", "GG Motion", "GG Play"])(
    "has every letter of %s",
    (name) => {
      const rows = pixelWord(name);
      expect(rows).toHaveLength(5);
      for (const row of rows) expect(row).toHaveLength(rows[0]!.length);
      // A letter the font lacks falls back to a blank space, so check each one draws.
      for (const ch of name.replace(/ /g, "")) expect(pixelWord(ch).join("")).toMatch(/#/);
    },
  );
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

  it("draws one round dot per lit pixel, like the app icon", () => {
    render(<PixelBrand name="GG" />);
    const mask = document
      .querySelector<HTMLElement>(".pixel-brand-art")
      ?.style.getPropertyValue("--brand-mask");
    const svg = decodeURIComponent(mask ?? "");
    const lit = pixelWord("GG").join("").split("#").length - 1;
    expect(svg.match(/<circle /g)).toHaveLength(lit);
    expect(svg).not.toContain("<rect");
  });

  it("holds the widest of the names it may show, so what follows it never moves", () => {
    const names = ["GG Coder", "GG Chat", "GG Motion"];
    render(<PixelBrand name="GG Chat" reserve={names} />);
    const widest = Math.max(...names.map((n) => pixelWord(n)[0]!.length * PX));
    expect(document.querySelector<HTMLElement>(".pixel-brand")?.style.minWidth).toBe(`${widest}px`);
  });
});
