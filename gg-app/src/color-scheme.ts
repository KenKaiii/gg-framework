import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

/**
 * Light / dark appearance. The choice is per machine (localStorage, which every
 * window shares), so flipping it in one window flips them all: the others hear
 * the `storage` event. "auto" follows macOS (or Windows) appearance live.
 *
 * Applied as `<html data-theme="light|dark">`; App.css keys every colour token
 * off that attribute.
 */
export type ColorSchemePref = "light" | "dark" | "auto";
export type ColorScheme = "light" | "dark";

const KEY = "gg-color-scheme";
// Before this setting existed the app was dark only, so dark stays the default
// rather than surprising anyone whose Mac is set to light.
const DEFAULT_PREF: ColorSchemePref = "dark";

function isPref(value: unknown): value is ColorSchemePref {
  return value === "light" || value === "dark" || value === "auto";
}

let unsaved: ColorSchemePref | undefined;

export function readColorSchemePref(storage?: Pick<Storage, "getItem">): ColorSchemePref {
  if (!storage && unsaved) return unsaved;
  try {
    const stored = (storage ?? localStorage).getItem(KEY);
    return isPref(stored) ? stored : DEFAULT_PREF;
  } catch {
    return DEFAULT_PREF;
  }
}

export function resolveColorScheme(pref: ColorSchemePref, systemDark: boolean): ColorScheme {
  if (pref === "auto") return systemDark ? "dark" : "light";
  return pref;
}

function systemQuery(): MediaQueryList | null {
  return typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;
}

/** The theme the native window takes: the app's choice, or the system's on auto. */
export function windowTheme(pref: ColorSchemePref): ColorScheme | null {
  return pref === "auto" ? null : pref;
}

let windowThemeSet: ColorScheme | null | undefined;

/**
 * macOS draws the window's frosted backing in the window's own appearance, so
 * a light app on a dark Mac would sit on dark glass and read as muddy grey.
 * The window takes the app's choice; on auto it follows the system again.
 */
function syncWindowTheme(pref: ColorSchemePref): void {
  const theme = windowTheme(pref);
  if (theme === windowThemeSet || !isTauri()) return;
  windowThemeSet = theme;
  getCurrentWindow()
    .setTheme(theme)
    .catch(() => {
      windowThemeSet = undefined;
    });
}

function apply(pref: ColorSchemePref): void {
  syncWindowTheme(pref);
  paintScheme(preview ?? pref);
}

function paintScheme(pref: ColorSchemePref): void {
  const scheme = resolveColorScheme(pref, systemQuery()?.matches ?? true);
  const { dataset } = document.documentElement;
  const switching = dataset.theme && dataset.theme !== scheme;
  dataset.theme = scheme;
  document.documentElement.style.colorScheme = scheme;
  if (!switching) return;

  // The previous wallpaper tint and text must never outlive their matching scheme.
  for (const layer of document.querySelectorAll(".app > .scene-out")) layer.remove();
  for (const animation of document.getAnimations?.() ?? []) {
    if (
      animation instanceof CSSTransition &&
      /color$|^(box-shadow|fill|stroke)$/.test(animation.transitionProperty)
    ) {
      animation.finish();
    }
  }
}

let preview: ColorSchemePref | undefined;

export function previewColorScheme(pref?: ColorSchemePref): void {
  preview = pref;
  paintScheme(pref ?? readColorSchemePref());
}

export function setColorSchemePref(pref: ColorSchemePref): void {
  try {
    localStorage.setItem(KEY, pref);
    unsaved = undefined;
  } catch {
    // Closing a preview reads the choice again even when storage is unavailable.
    unsaved = pref;
  }
  apply(pref);
}

/**
 * Set `data-theme` before the first paint and keep it current: system changes
 * (for "auto") and changes made in another window. Call once per window.
 */
export function installColorScheme(): void {
  apply(readColorSchemePref());
  systemQuery()?.addEventListener("change", () => apply(readColorSchemePref()));
  window.addEventListener("storage", (event) => {
    if (event.key === KEY || event.key === null) {
      unsaved = undefined;
      apply(readColorSchemePref());
    }
  });
}
