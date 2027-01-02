import { useSyncExternalStore } from "react";
import { resolveColor } from "./theme";

// The Studio's canvases draw in the theme's brightest ink (--bright), so they
// follow light and dark. Canvas can't read CSS variables, so resolve it here.

const FALLBACK = "236,241,247";
const HEAT_FALLBACK = "255,122,89";

/** A colour token as an `r,g,b` triple, or `fallback` if it isn't a plain hex. */
export function tokenRgb(token: string, fallback: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(resolveColor(`var(${token})`).trim())?.[1];
  if (!hex) return fallback;
  return [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16)).join(",");
}

/** `--bright` as an `r,g,b` triple. */
export function inkRgb(): string {
  return tokenRgb("--bright", FALLBACK);
}

/** `--heat`, the coral fresh ink lands in, as an `r,g,b` triple. */
export function heatRgb(): string {
  return tokenRgb("--heat", HEAT_FALLBACK);
}

/** Two `r,g,b` triples mixed, `t` of the way from `a` to `b`. */
export function mixRgb(a: string, b: string, t: number): string {
  const x = a.split(",").map(Number);
  const y = b.split(",").map(Number);
  const k = Math.max(0, Math.min(1, t));
  return x.map((v, i) => Math.round(v + ((y[i] ?? v) - v) * k)).join(",");
}

/** The ink, warmed toward `--heat` by `heat` (0 plain, 1 full coral). */
export function hotInk(heat: number, alpha = 1): string {
  return `rgba(${heat > 0 ? mixRgb(inkRgb(), heatRgb(), heat) : inkRgb()},${alpha})`;
}

export function ink(alpha = 1): string {
  return `rgba(${inkRgb()},${alpha})`;
}

function subscribeTheme(onChange: () => void): () => void {
  if (typeof MutationObserver === "undefined") return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-palette", "data-wallpaper"],
  });
  return () => observer.disconnect();
}

export function useWindowScheme(): "light" | "dark" {
  return useSyncExternalStore(subscribeTheme, () =>
    document.documentElement.dataset.theme === "light" ? "light" : "dark",
  );
}

const readTheme = (): string => {
  const { theme, palette, wallpaper } = document.documentElement.dataset;
  return `${theme ?? "dark"}:${palette ?? ""}:${wallpaper ?? ""}`;
};

/** The current theme name; canvases repaint when it changes. */
export function useThemeName(): string {
  return useSyncExternalStore(subscribeTheme, readTheme);
}
