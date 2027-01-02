// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  BACKGROUNDS,
  DEFAULT_LOOK,
  installWindowBacking,
  readAppearance,
  wallpaperImage,
} from "./appearance";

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

it("paints the native backing on theme and palette changes, not on each resize", async () => {
  const root = document.documentElement;
  const paint = vi.fn(async (_color: string) => {});
  root.style.setProperty("--window-backing", "#06080d");
  const stop = installWindowBacking(paint);
  try {
    root.dataset.resizing = "";
    await Promise.resolve();
    expect(paint).toHaveBeenCalledExactlyOnceWith("#06080d");
    root.style.setProperty("--window-backing", "#fafbfe");
    root.dataset.theme = "light";
    await Promise.resolve();
    expect(paint).toHaveBeenLastCalledWith("#fafbfe");
    root.style.setProperty("--window-backing", "#deecda");
    root.dataset.palette = "Forest";
    await Promise.resolve();
    expect(paint).toHaveBeenLastCalledWith("#deecda");
    expect(paint).toHaveBeenCalledTimes(3);
  } finally {
    stop();
    root.style.removeProperty("--window-backing");
    delete root.dataset.resizing;
    delete root.dataset.theme;
    delete root.dataset.palette;
  }
});

it("only ships the eight licensed loops and won't restore local previews in a release", () => {
  const clips = Object.keys(import.meta.glob("../public/backgrounds/*.mp4", { query: "?url" }));
  expect(BACKGROUNDS.Live).toHaveLength(8);
  expect(clips.sort()).toEqual(
    BACKGROUNDS.Live.map((id) => `../public/backgrounds/${id}.mp4`).sort(),
  );
  for (const wallpaper of ["coffee-shop", "forest-of-light", "lotus-pond"]) {
    localStorage.setItem("gg.appearance", JSON.stringify({ wallpaper, palette: "Nord" }));
    expect(readAppearance()).toEqual({ ...DEFAULT_LOOK, palette: "Nord" });
  }
});
