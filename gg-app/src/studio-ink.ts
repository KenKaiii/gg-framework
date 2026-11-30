import { useSyncExternalStore } from "react";
import { resolveColor } from "./theme";

// The Studio's canvases draw in the theme's brightest ink (--bright), so they
// follow light and dark. Canvas can't read CSS variables, so resolve it here.

const FALLBACK = "236,241,247";

/** `--bright` as an `r,g,b` triple. */
export function inkRgb(): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(resolveColor("var(--bright)").trim())?.[1];
  if (!hex) return FALLBACK;
  return [0, 2, 4].map((k) => parseInt(hex.slice(k, k + 2), 16)).join(",");
}

export function ink(alpha = 1): string {
  return `rgba(${inkRgb()},${alpha})`;
}

function subscribeTheme(onChange: () => void): () => void {
  if (typeof MutationObserver === "undefined") return () => {};
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

const readTheme = (): string => document.documentElement.dataset.theme ?? "dark";

/** The current theme name; canvases repaint when it changes. */
export function useThemeName(): string {
  return useSyncExternalStore(subscribeTheme, readTheme);
}
