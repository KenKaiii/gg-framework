// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { BACKGROUNDS, DEFAULT_LOOK, readAppearance, wallpaperImage } from "./appearance";

afterEach(() => localStorage.clear());

it("only loads known wallpaper and palette IDs", () => {
  for (const value of [
    "{",
    JSON.stringify({ palette: "constructor", wallpaper: "../bad" }),
    JSON.stringify({ palette: ["Nord"], wallpaper: "url(https://invalid)" }),
  ]) {
    localStorage.setItem("gg.appearance", value);
    expect(readAppearance()).toEqual(DEFAULT_LOOK);
  }
});

it("replaces the old blank background without changing a saved palette or motion preference", () => {
  localStorage.setItem(
    "gg.appearance",
    JSON.stringify({ wallpaper: "none", palette: "Nord", motion: false }),
  );
  expect(readAppearance()).toEqual({ wallpaper: "onyx", palette: "Nord", motion: false });
});

it("keeps the saved IDs even when the subject or picker label changes", () => {
  const savedIds = [
    "onyx waves glade meadow village fields highlands milky-way canopy tuscany stargaze glacier",
    "skyline night-shift grove ridge cabin dunes aurora highway",
    "crossing storm sanctuary harbor mist hollow atlantis moonrise",
    "cypresses wave oxbow terrace ford island river garden",
  ]
    .join(" ")
    .split(" ");
  for (const wallpaper of savedIds) {
    const look = { wallpaper, palette: "Forest", motion: false };
    localStorage.setItem("gg.appearance", JSON.stringify(look));
    expect(readAppearance()).toEqual(look);
  }
});

it("ships a local image and thumbnail for every artwork", () => {
  const files = import.meta.glob("../public/backgrounds/**/*.webp", { query: "?url" });
  const all = Object.values(BACKGROUNDS).flat();
  expect(new Set(all).size).toBe(all.length);
  expect(Object.keys(files)).toHaveLength((all.length - 2) * 2);
  for (const id of all) {
    if (id === "onyx" || id === "waves") {
      expect(wallpaperImage(id)).toBe(`var(--${id})`);
      expect(wallpaperImage(id, true)).toBe(wallpaperImage(id));
      continue;
    }
    for (const thumb of [true, false]) {
      const asset = wallpaperImage(id, thumb).slice(5, -2);
      expect(asset).toBe(`/backgrounds/${thumb ? "thumbs/" : ""}${id}.webp`);
      expect(Object.keys(files)).toContain(`../public${asset}`);
    }
  }
});
